package feature_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib"
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/cache"
	"go.laravel.com/config"
	"go.laravel.com/console"
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/queue"

	"github.com/2made1ra/kvak/bootstrap"
	"github.com/2made1ra/kvak/database/factories"
	"github.com/2made1ra/kvak/database/migrations"
	"github.com/2made1ra/kvak/database/seeders"
	"github.com/2made1ra/kvak/models"
)

type migrationCheck struct {
	tables      []string
	insert      string
	invalid     string
	invalidCode string
}

func TestPostgreSQLMigrations(t *testing.T) {
	pool, _ := testDatabase(t)
	ctx := t.Context()
	provider, err := migrations.New(pool)
	if err != nil {
		t.Fatal(err)
	}

	execSQL(t, pool, "CREATE TABLE migration_control (value text PRIMARY KEY)")
	execSQL(t, pool, "INSERT INTO migration_control VALUES ('контроль до первой миграции')")
	previous := []string{"migration_control"}
	checks := []migrationCheck{
		{
			tables:      []string{"users"},
			insert:      "INSERT INTO users (id, handle, password_hash) VALUES (1, '@mira', 'hash'), (2, '@miRa', 'hash'), (3, '@yan', 'hash')",
			invalid:     "INSERT INTO users (handle, password_hash) VALUES ('@Mira', 'hash')",
			invalidCode: "23514",
		},
		{
			tables:      []string{"sessions"},
			insert:      "INSERT INTO sessions (id, user_id, payload, last_activity) VALUES ('signed-in', 1, '{}', '2026-12-04 09:00:00Z'), ('guest', NULL, '{}', '2026-12-04 09:00:00Z')",
			invalid:     "INSERT INTO sessions (id, user_id, payload, last_activity) VALUES ('invalid', 9, '{}', now())",
			invalidCode: "23503",
		},
		{
			tables:      []string{"chats"},
			insert:      "INSERT INTO chats (id, kind, user_low, user_high, owner_id) VALUES (11, 'direct', 1, 3, NULL), (21, 'group', NULL, NULL, 1)",
			invalid:     "INSERT INTO chats (kind, user_low, user_high) VALUES ('direct', 1, 3)",
			invalidCode: "23505",
		},
		{
			tables:      []string{"group_members"},
			insert:      "INSERT INTO group_members (group_id, user_id) VALUES (21, 2), (21, 3)",
			invalid:     "INSERT INTO group_members (group_id, user_id) VALUES (11, 2)",
			invalidCode: "23503",
		},
		{
			tables:      []string{"messages"},
			insert:      "INSERT INTO messages (chat_id, seq, author_id, operation_id, body, created_at) VALUES (11, 1, 1, '31161ee4-3f25-4775-a1a8-000000000001', 'Встретимся?', '2026-12-04 09:00:00Z')",
			invalid:     "INSERT INTO messages (chat_id, seq, author_id, operation_id, body) VALUES (11, 2, 1, '31161ee4-3f25-4775-a1a8-000000000001', 'Встретимся?')",
			invalidCode: "23505",
		},
		{
			tables:      []string{"notification_jobs"},
			insert:      "INSERT INTO notification_jobs (chat_id, kind, affected_user_id) VALUES (11, 'message', NULL), (21, 'membership', 3)",
			invalid:     "INSERT INTO notification_jobs (chat_id, kind) VALUES (21, 'membership')",
			invalidCode: "23514",
		},
		{
			tables:      []string{"jobs", "failed_jobs", "job_batches", "job_batch_jobs", "cache", "cache_locks"},
			insert:      "INSERT INTO jobs (queue, payload, available_at, created_at) VALUES ('default', '{}', '2026-12-04 09:00:00Z', '2026-12-04 09:00:00Z')",
			invalid:     "INSERT INTO jobs (queue, payload, created_at) VALUES ('default', '{}', now())",
			invalidCode: "23502",
		},
	}

	for index, check := range checks {
		version := int64(index + 1)
		if !t.Run(check.tables[0], func(t *testing.T) {
			prior := snapshot(t, pool, previous)
			for _, table := range check.tables {
				assertTable(t, pool, table, false)
			}

			for pass := 1; pass <= 2; pass++ {
				result, err := provider.UpByOne(ctx)
				if err != nil || result.Source.Version != version {
					t.Fatalf("up %d = %v, %v", pass, result, err)
				}
				for _, table := range check.tables {
					assertTable(t, pool, table, true)
				}
				execSQL(t, pool, check.insert)
				_, err = pool.ExecContext(ctx, check.invalid)
				var pgErr *pgconn.PgError
				if !errors.As(err, &pgErr) || pgErr.Code != check.invalidCode {
					t.Fatalf("invalid row: want SQLSTATE %s, got %v", check.invalidCode, err)
				}
				if pass == 1 {
					if _, err := provider.Down(ctx); err != nil {
						t.Fatal(err)
					}
					assertVersion(t, provider.GetDBVersion, version-1)
					for _, table := range check.tables {
						assertTable(t, pool, table, false)
					}
				}
				if got := snapshot(t, pool, previous); got != prior {
					t.Fatalf("control data changed after pass %d: %s", pass, got)
				}
			}
			assertVersion(t, provider.GetDBVersion, version)
		}) {
			t.FailNow()
		}
		previous = append(previous, check.tables...)
	}

	pending, err := provider.HasPending(ctx)
	if err != nil || pending {
		t.Fatalf("unverified migrations: pending=%t, err=%v", pending, err)
	}
}

func TestPostgreSQLRuntime(t *testing.T) {
	pool, databaseURL := testDatabase(t)
	root := t.TempDir()
	publicBuild := filepath.Join(root, "public", "build")
	if err := os.MkdirAll(publicBuild, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{
		"manifest.json":  `{"resources/js/app.tsx":{"file":"app-fixture.js"}}`,
		"app-fixture.js": `export {};`,
	} {
		if err := os.WriteFile(filepath.Join(publicBuild, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	options := bootstrap.Options()
	options.Env = config.NewEnv(map[string]string{
		"APP_BASE_PATH":    root,
		"APP_ENV":          "testing",
		"APP_KEY":          "base64:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
		"DATABASE_URL":     databaseURL,
		"SESSION_DRIVER":   "database",
		"CACHE_STORE":      "database",
		"QUEUE_CONNECTION": "database",
		"BCRYPT_ROUNDS":    "4",
	})
	options.Jobs = append(options.Jobs, queueProbe{})
	app, err := laravel.New(options)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := app.Close(); err != nil {
			t.Error(err)
		}
	})
	ctx := app.Context(t.Context())
	call := func(args ...string) {
		t.Helper()
		if err := app.Call(ctx, console.New(nil, io.Discard, io.Discard), args...); err != nil {
			t.Fatalf("%v: %v", args, err)
		}
	}

	call("db:up")
	call("db:seed", "demo")
	call("db:seed", "demo")
	var passwordHash string
	if err := pool.QueryRowContext(ctx, "SELECT password_hash FROM users WHERE handle = '@mira'").Scan(&passwordHash); err != nil {
		t.Fatal(err)
	}
	if !hash.Check(seeders.DemoPassword, passwordHash) {
		t.Fatal("demo account password hash does not match")
	}
	provider := auth.ModelUsers[models.User]{Username: "handle"}
	for _, handle := range []string{"@mira", "@miRa"} {
		user, err := provider.FindForLogin(ctx, handle)
		if err != nil || user == nil || user.Handle != handle || user.Password != passwordHash {
			t.Fatalf("the session provider could not load the exact account %q: %v", handle, err)
		}
	}
	for _, check := range []struct {
		query string
		want  int
	}{
		{"SELECT count(*) FROM users", 4},
		{"SELECT count(*) FROM chats WHERE kind = 'direct'", 1},
		{"SELECT count(*) FROM chats WHERE kind = 'group'", 1},
		{"SELECT count(*) FROM group_members", 2},
		{"SELECT count(*) FROM messages WHERE seq = 1", 2},
	} {
		var count int
		if err := pool.QueryRowContext(ctx, check.query).Scan(&count); err != nil || count != check.want {
			t.Fatalf("%s: got %d, want %d, err=%v", check.query, count, check.want, err)
		}
	}
	if _, err := factories.User.Create(ctx); err != nil {
		t.Fatalf("create a factory user: %v", err)
	}

	if _, err := queue.Dispatch(ctx, queueProbe{Value: "доставлено"}); err != nil {
		t.Fatal(err)
	}
	call("queue:work", "--stop-when-empty")
	value, found, err := cache.Get[string](ctx, "queue-probe")
	if err != nil || !found || value != "доставлено" {
		t.Fatalf("queue worker probe: value=%q, err=%v", value, err)
	}

	response := httptest.NewRecorder()
	app.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8000/", nil))
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "Shell") ||
		!strings.Contains(response.Body.String(), "/build/app-fixture.js") || len(response.Result().Cookies()) == 0 {
		t.Fatalf("shell HTTP response %d: %s", response.Code, response.Body.String())
	}
	asset := httptest.NewRecorder()
	app.ServeHTTP(asset, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8000/build/app-fixture.js", nil))
	if asset.Code != http.StatusOK || asset.Body.String() != "export {};" {
		t.Fatalf("asset HTTP response %d: %s", asset.Code, asset.Body.String())
	}

	rollback := errors.New("control rollback")
	for _, outcome := range []error{rollback, nil} {
		err := db.Transaction(ctx, func(ctx context.Context) error {
			_, err := db.From(ctx).ExecContext(ctx, "INSERT INTO notification_jobs (chat_id, kind) VALUES ($1, 'message')", seeders.DemoDirectID)
			if err != nil {
				return err
			}
			return outcome
		})
		if !errors.Is(err, outcome) {
			t.Fatalf("transactional outbox insert: got %v, want %v", err, outcome)
		}
	}
	var jobs int
	if err := pool.QueryRowContext(ctx, "SELECT count(*) FROM notification_jobs").Scan(&jobs); err != nil || jobs != 1 {
		t.Fatalf("committed outbox jobs = %d, want 1, err=%v", jobs, err)
	}
}

type queueProbe struct {
	Value string
}

func (job queueProbe) Handle(ctx context.Context) error {
	return cache.Put(ctx, "queue-probe", job.Value, time.Minute)
}

func testDatabase(t *testing.T) (*sql.DB, string) {
	t.Helper()
	raw := os.Getenv("KVAK_TEST_DATABASE_URL")
	if raw == "" {
		t.Skip("run ./scripts/test-postgres to start a dedicated PostgreSQL 18.7 database")
	}
	dsn, err := url.Parse(raw)
	if err != nil || dsn.Path != "/kvak_test" {
		t.Fatal("KVAK_TEST_DATABASE_URL must identify the dedicated kvak_test database")
	}
	admin, err := sql.Open("pgx", dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Close() })

	var dbName, version string
	if err := admin.QueryRowContext(t.Context(), "SELECT current_database(), current_setting('server_version_num')").Scan(&dbName, &version); err != nil {
		t.Fatal(err)
	}
	if dbName != "kvak_test" || version != "180007" {
		t.Fatalf("expected kvak_test on PostgreSQL 18.7, got %s on %s", dbName, version)
	}
	schema := "integration_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	execSQL(t, admin, "CREATE SCHEMA "+schema)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := admin.ExecContext(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	query := dsn.Query()
	query.Set("search_path", schema)
	dsn.RawQuery = query.Encode()
	pool, err := sql.Open("pgx", dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Close() })
	return pool, dsn.String()
}

func execSQL(t *testing.T, pool *sql.DB, statement string) {
	t.Helper()
	if _, err := pool.ExecContext(t.Context(), statement); err != nil {
		t.Fatal(err)
	}
}

func assertVersion(t *testing.T, version func(context.Context) (int64, error), want int64) {
	t.Helper()
	got, err := version(t.Context())
	if err != nil || got != want {
		t.Fatalf("schema version = %d, want %d, err=%v", got, want, err)
	}
}

func assertTable(t *testing.T, pool *sql.DB, name string, want bool) {
	t.Helper()
	var exists bool
	err := pool.QueryRowContext(t.Context(), "SELECT to_regclass($1) IS NOT NULL", name).Scan(&exists)
	if err != nil || exists != want {
		t.Fatalf("table %s exists=%t, want %t, err=%v", name, exists, want, err)
	}
}

func snapshot(t *testing.T, pool *sql.DB, tables []string) string {
	t.Helper()
	var rows strings.Builder
	for _, table := range tables {
		var data string
		query := fmt.Sprintf("SELECT coalesce(jsonb_agg(row ORDER BY row::text)::text, '[]') FROM (SELECT to_jsonb(t) AS row FROM %s AS t) AS snapshot", table)
		if err := pool.QueryRowContext(t.Context(), query).Scan(&data); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintln(&rows, data)
	}
	return rows.String()
}
