package feature_test

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/console"
	"go.laravel.com/hash"

	"github.com/2made1ra/kvak/bootstrap"
)

const task16Password = "Fictional river fog 17"

func TestDirectChatOpeningAndPrivacy(t *testing.T) {
	pool, baseURL := task16App(t)
	mira := task16Login(t, baseURL, "@mira")
	yan := task16Login(t, baseURL, "@yan")
	otherYan := task16Login(t, baseURL, "@yAn")

	type result struct {
		response *http.Response
		err      error
	}
	first := make(chan result, 1)
	second := make(chan result, 1)
	start := make(chan struct{})
	miraOpen := mira.openRequest(t, "@yan")
	yanOpen := yan.openRequest(t, "@mira")
	go func() {
		<-start
		response, err := mira.client.Do(miraOpen)
		first <- result{response, err}
	}()
	go func() {
		<-start
		response, err := yan.client.Do(yanOpen)
		second <- result{response, err}
	}()
	close(start)
	miraResult, yanResult := <-first, <-second
	id := task16ChatID(t, "Mira's reciprocal open", miraResult.response, miraResult.err)
	if got := task16ChatID(t, "Yan's reciprocal open", yanResult.response, yanResult.err); got != id {
		t.Fatalf("reciprocal open chat ID: got %q, want %q", got, id)
	}

	participants := []struct {
		session task16Session
		peer    string
	}{{mira, "@yan"}, {yan, "@mira"}}
	for _, participant := range participants {
		rows := task16Rows(t, participant.session, id)
		if want := map[string]string{"handle": participant.peer}; rows[0].Kind != "direct" ||
			!reflect.DeepEqual(rows[0].Peer, want) || string(rows[0].LastMessage) != "null" {
			t.Fatalf("%s empty direct row: got kind=%q, peer=%v, last_message=%s, want direct, %v, null",
				participant.session.handle, rows[0].Kind, rows[0].Peer, rows[0].LastMessage, want)
		}
	}

	const privateText = "Meet by the river at noon"
	task16Message(t, pool, id, 1, privateText, "2026-12-04T09:00:00Z")
	for _, participant := range participants {
		response, err := participant.session.client.Do(participant.session.openRequest(t, participant.peer))
		if got := task16ChatID(t, "reopen by "+participant.session.handle, response, err); got != id {
			t.Fatalf("%s reopen chat ID: got %q, want %q", participant.session.handle, got, id)
		}
	}
	rows := task16Rows(t, yan, id)
	task16Preview(t, "Yan's private direct preview", rows[0], "1", map[string]string{"handle": "@mira"}, privateText, "2026-12-04T09:00:00Z")
	task16Rows(t, otherYan)

	request := otherYan.request(t, http.MethodGet, "/chats/"+id, "")
	request.Header.Set("X-Inertia", "true")
	response, err := otherYan.client.Do(request)
	var page struct {
		Props json.RawMessage `json:"props"`
	}
	task16Decode(t, "third user opens direct link", response, err, http.StatusOK, &page)
	if len(page.Props) == 0 || page.Props[0] != '{' {
		t.Fatalf("third user's direct link props: got %s, want an Inertia props object", page.Props)
	}
	for _, forbidden := range []string{"@mira", "@yan", privateText} {
		if strings.Contains(string(page.Props), forbidden) {
			t.Fatalf("third user's direct link props contain %q: got %s, want a shell without conversation data", forbidden, page.Props)
		}
	}
}

type task16Session struct {
	client  *http.Client
	baseURL string
	handle  string
	csrf    string
}

func task16App(t *testing.T) (*sql.DB, string) {
	t.Helper()
	pool, databaseURL := testDatabase(t)
	options := bootstrap.Options()
	options.Env = config.NewEnv(map[string]string{
		"APP_BASE_PATH":    t.TempDir(),
		"APP_ENV":          "testing",
		"APP_KEY":          "base64:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
		"DATABASE_URL":     databaseURL,
		"SESSION_DRIVER":   "database",
		"CACHE_STORE":      "database",
		"QUEUE_CONNECTION": "database",
		"BCRYPT_ROUNDS":    "4",
	})
	app, err := laravel.New(options)
	if err != nil {
		t.Fatalf("start TASK-16 app: %v", err)
	}
	t.Cleanup(func() {
		if err := app.Close(); err != nil {
			t.Error(err)
		}
	})
	ctx := app.Context(t.Context())
	if err := app.Call(ctx, console.New(nil, io.Discard, io.Discard), "db:up"); err != nil {
		t.Fatalf("migrate TASK-16 fixtures: %v", err)
	}
	password, err := hash.Make(ctx, task16Password)
	if err != nil {
		t.Fatalf("hash fixture password: %v", err)
	}
	if _, err := pool.ExecContext(ctx, `
		INSERT INTO users (id, handle, password_hash, display_name, about, visibility) VALUES
		(1, '@mira', $1, 'Mira', 'Private about Mira', 'self'),
		(2, '@yan', $1, 'Yan', 'Private about Yan', 'self'),
		(3, '@yAn', $1, 'Other Yan', 'Private about the other Yan', 'self')`, password); err != nil {
		t.Fatalf("create private fixture accounts: %v", err)
	}
	server := httptest.NewServer(app)
	t.Cleanup(server.Close)
	return pool, server.URL
}

func task16Login(t *testing.T, baseURL, handle string) task16Session {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("%s create cookie jar: %v", handle, err)
	}
	session := task16Session{
		client:  &http.Client{Jar: jar, Timeout: 10 * time.Second},
		baseURL: baseURL,
		handle:  handle,
	}
	request := session.request(t, http.MethodGet, "/", "")
	request.Header.Set("X-Inertia", "true")
	response, err := session.client.Do(request)
	var page struct {
		Props struct {
			CSRF string `json:"csrf_token"`
		} `json:"props"`
	}
	task16Decode(t, handle+" get guest shell", response, err, http.StatusOK, &page)
	if page.Props.CSRF == "" {
		t.Fatalf("%s guest shell csrf_token: got %q, want a token for POST /api/session", handle, page.Props.CSRF)
	}
	session.csrf = page.Props.CSRF
	input, err := json.Marshal(map[string]string{"handle": handle, "password": task16Password})
	if err != nil {
		t.Fatalf("%s encode login: %v", handle, err)
	}
	response, err = session.client.Do(session.request(t, http.MethodPost, "/api/session", string(input)))
	var signedIn struct {
		Handle string `json:"handle"`
		CSRF   string `json:"csrf_token"`
	}
	task16Decode(t, handle+" POST /api/session", response, err, http.StatusOK, &signedIn)
	if signedIn.Handle != handle || signedIn.CSRF == "" {
		t.Fatalf("login as %s: got handle=%q, has CSRF=%t, want handle=%q and a token",
			handle, signedIn.Handle, signedIn.CSRF != "", handle)
	}
	session.csrf = signedIn.CSRF
	return session
}

func (s task16Session) request(t *testing.T, method, path, body string) *http.Request {
	t.Helper()
	request, err := http.NewRequestWithContext(t.Context(), method, s.baseURL+path, strings.NewReader(body))
	if err != nil {
		t.Fatalf("%s %s %s: %v", s.handle, method, path, err)
	}
	request.Header.Set("Accept", "application/json")
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if s.csrf != "" {
		request.Header.Set("X-CSRF-TOKEN", s.csrf)
	}
	return request
}

func (s task16Session) openRequest(t *testing.T, peer string) *http.Request {
	t.Helper()
	input, err := json.Marshal(map[string]string{"handle": peer})
	if err != nil {
		t.Fatalf("encode direct open for %s: %v", peer, err)
	}
	return s.request(t, http.MethodPost, "/api/direct-chats", string(input))
}

func task16ChatID(t *testing.T, operation string, response *http.Response, err error) string {
	t.Helper()
	var result struct {
		ID string `json:"chat_id"`
	}
	task16Decode(t, operation, response, err, http.StatusOK, &result)
	id, parseErr := strconv.ParseInt(result.ID, 10, 64)
	if parseErr != nil || id < 1 || strconv.FormatInt(id, 10) != result.ID {
		t.Fatalf("%s chat_id: got %q, want a positive decimal ID string", operation, result.ID)
	}
	return result.ID
}

func task16Decode(t *testing.T, operation string, response *http.Response, err error, wantStatus int, dst any) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", operation, err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("%s read response: %v", operation, err)
	}
	if response.StatusCode != wantStatus {
		t.Fatalf("%s: got status %d, want %d, body=%s", operation, response.StatusCode, wantStatus, body)
	}
	if err := json.Unmarshal(body, dst); err != nil {
		t.Fatalf("%s: got %s, want a JSON response: %v", operation, body, err)
	}
}
