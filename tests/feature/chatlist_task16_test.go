package feature_test

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestChatListRefreshAndRevocation(t *testing.T) {
	pool, baseURL := task16App(t)
	execSQL(t, pool, `
		INSERT INTO chats (id, kind, owner_id, user_low, user_high) VALUES
		(2, 'group', 1, NULL, NULL),
		(10, 'direct', NULL, 1, 2)
	`)
	execSQL(t, pool, "INSERT INTO group_members (group_id, user_id) VALUES (2, 2)")
	task16Message(t, pool, "2", 1, "Group plans", "2026-12-04T09:00:00Z")

	mira := task16Login(t, baseURL, "@mira")
	yan := task16Login(t, baseURL, "@yan")
	privateMira := map[string]string{"handle": "@mira"}
	rows := task16Rows(t, yan, "2", "10")
	if rows[0].Kind != "group" || rows[0].Owner != "@mira" || string(rows[1].LastMessage) != "null" {
		t.Fatalf("initial list: got group row %+v, direct last_message=%s, want group owned by @mira before an empty direct",
			rows[0], rows[1].LastMessage)
	}
	task16Preview(t, "initial group preview", rows[0], "1", privateMira, "Group plans", "2026-12-04T09:00:00Z")

	task16Message(t, pool, "10", 1, "Direct plans", "2026-12-04T09:01:00Z")
	rows = task16Rows(t, yan, "10", "2")
	task16Preview(t, "refreshed direct preview", rows[0], "1", privateMira, "Direct plans", "2026-12-04T09:01:00Z")

	execSQL(t, pool, "DELETE FROM group_members WHERE group_id = 2 AND user_id = 2")
	task16Message(t, pool, "2", 2, "Owner update after removal", "2026-12-04T09:02:00Z")
	rows = task16Rows(t, yan, "10")
	task16Preview(t, "remaining direct preview after removal", rows[0], "1", privateMira, "Direct plans", "2026-12-04T09:01:00Z")
	rows = task16Rows(t, mira, "2", "10")
	task16Preview(t, "current owner group preview after removal", rows[0], "2",
		map[string]string{"handle": "@mira", "display_name": "Mira", "about": "Private about Mira"},
		"Owner update after removal", "2026-12-04T09:02:00Z")
}

// Commit a message snapshot at a known time so list ordering is deterministic.
// Message sending and notification processing are exercised at their own boundaries.
func task16Message(t *testing.T, pool *sql.DB, chatID string, seq int, body, createdAt string) {
	t.Helper()
	_, err := pool.ExecContext(t.Context(), `
		WITH updated AS (
			UPDATE chats SET last_seq = $2, last_activity_at = $5::text::timestamptz WHERE id = $1::text::bigint RETURNING id
		)
		INSERT INTO messages (chat_id, seq, author_id, operation_id, body, created_at)
		VALUES ((SELECT id FROM updated), $2, 1, $3::text::uuid, $4, $5::text::timestamptz)
	`, chatID, seq, uuid.NewString(), body, createdAt)
	if err != nil {
		t.Fatalf("commit fixture message %s/%d: %v", chatID, seq, err)
	}
}

type task16Row struct {
	ID          string            `json:"chat_id"`
	Kind        string            `json:"kind"`
	Peer        map[string]string `json:"peer"`
	Owner       string            `json:"owner_handle"`
	LastMessage json.RawMessage   `json:"last_message"`
}

func task16Rows(t *testing.T, session task16Session, wantIDs ...string) []task16Row {
	t.Helper()
	response, err := session.client.Do(session.request(t, http.MethodGet, "/api/chats", ""))
	var result struct {
		Items []task16Row `json:"items"`
	}
	task16Decode(t, session.handle+" GET /api/chats", response, err, http.StatusOK, &result)
	gotIDs := make([]string, 0, len(result.Items))
	for _, row := range result.Items {
		gotIDs = append(gotIDs, row.ID)
	}
	if result.Items == nil || !slices.Equal(gotIDs, wantIDs) {
		t.Fatalf("%s GET /api/chats: got items=%+v, want array with chat IDs %v in order", session.handle, result.Items, wantIDs)
	}
	return result.Items
}

func task16Preview(t *testing.T, operation string, row task16Row, seq string, author map[string]string, body, createdAt string) {
	t.Helper()
	var got struct {
		Seq       string            `json:"seq"`
		Author    map[string]string `json:"author"`
		Body      string            `json:"body"`
		CreatedAt string            `json:"created_at"`
	}
	if err := json.Unmarshal(row.LastMessage, &got); err != nil {
		t.Fatalf("%s: got last_message=%s, want preview object: %v", operation, row.LastMessage, err)
	}
	timestamp, err := time.Parse(time.RFC3339, got.CreatedAt)
	_, offset := timestamp.Zone()
	wantTime, fixtureErr := time.Parse(time.RFC3339, createdAt)
	if fixtureErr != nil {
		t.Fatalf("%s: invalid expected fixture timestamp %q: %v", operation, createdAt, fixtureErr)
	}
	if got.Seq != seq || !reflect.DeepEqual(got.Author, author) || got.Body != body ||
		err != nil || offset != 0 || !timestamp.Equal(wantTime) {
		t.Fatalf("%s: got %+v, want seq=%q, author=%v, body=%q, created_at=%q",
			operation, got, seq, author, body, createdAt)
	}
}
