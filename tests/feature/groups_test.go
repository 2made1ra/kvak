package feature_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"testing"

	"github.com/google/uuid"
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/console"
	"golang.org/x/net/html"

	"github.com/2made1ra/kvak/bootstrap"
	"github.com/2made1ra/kvak/database/seeders"
)

func TestGroupMembershipRevokesAccess(t *testing.T) {
	app := groupTestApp(t)
	mira := signInToGroupTest(t, app, "@mira")
	yan := signInToGroupTest(t, app, "@yan")
	otherYan := signInToGroupTest(t, app, "@yAn")
	lev := signInToGroupTest(t, app, "@lev")

	for _, test := range []struct {
		name string
		body map[string]any
	}{
		{"owner field", map[string]any{"owner_handle": "@yan"}},
		{"participants field", map[string]any{"member_handles": []string{"@yan"}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			mira.reject(t, http.MethodPost, "/api/groups", test.body, http.StatusUnprocessableEntity, "invalid_input")
		})
	}

	created := groupJSON[struct {
		ChatID string `json:"chat_id"`
	}](t, mira.request(t, http.MethodPost, "/api/groups", map[string]any{}, http.StatusCreated))
	chatID := created.ChatID
	value, err := strconv.ParseInt(chatID, 10, 64)
	if err != nil || value < 1 || strconv.FormatInt(value, 10) != chatID {
		t.Fatalf("create group chat_id = %q, want a positive decimal string", chatID)
	}

	roster := "/api/groups/" + chatID + "/members"
	messages := "/api/chats/" + chatID + "/messages"
	member := func(handle string) string { return roster + "/" + url.QueryEscape(handle) }

	checkGroupRoster(t, mira, roster, "@mira")
	checkGroupList(t, mira, chatID, "")
	checkGroupAbsent(t, yan, chatID)
	before := groupSend(t, mira, chatID, "1", newGroupDraft("До вступления Яна"))

	mira.noContent(t, http.MethodPut, member("@yan"))
	mira.noContent(t, http.MethodPut, member("@yan"))
	checkGroupList(t, yan, chatID, before.Body)
	checkGroupAbsent(t, otherYan, chatID)
	otherYan.reject(t, http.MethodGet, roster, nil, http.StatusNotFound, "chat_unavailable")
	otherYan.reject(t, http.MethodPut, member("@lev"), nil, http.StatusNotFound, "chat_unavailable")
	mira.reject(t, http.MethodPut, member("@yAN"), nil, http.StatusNotFound, "user_not_found")
	mira.reject(t, http.MethodDelete, member("@yAN"), nil, http.StatusNotFound, "user_not_found")
	checkGroupRoster(t, yan, roster, "@mira", "@yan")
	checkGroupHistory(t, yan, messages, groupSeenAs(before, "@yan"))

	yan.reject(t, http.MethodPut, member("@lev"), nil, http.StatusForbidden, "not_owner")
	checkGroupAbsent(t, lev, chatID)
	mira.noContent(t, http.MethodPut, member("@lev"))
	mira.noContent(t, http.MethodPut, member("@yAn"))
	yan.reject(t, http.MethodDelete, member("@lev"), nil, http.StatusForbidden, "not_owner")
	mira.reject(t, http.MethodDelete, member("@mira"), nil, http.StatusConflict, "owner_membership_required")
	checkGroupRoster(t, yan, roster, "@mira", "@yan", "@lev", "@yAn")

	// The sender loses its acknowledgement. A different session confirms the commit before the retry.
	yanDraft := newGroupDraft("Я здесь")
	yan.request(t, http.MethodPost, messages, yanDraft, http.StatusCreated)
	history := groupHistory(t, mira, messages+"?after=1")
	wantYan := groupMessage{ChatID: chatID, Seq: "2", Author: groupPerson{Handle: "@yan"}, Body: yanDraft.Body}
	if len(history) != 1 {
		t.Fatalf("owner reads committed send after position 1: got %+v, want one message %+v", history, wantYan)
	}
	wantYan.CreatedAt = history[0].CreatedAt
	if wantYan.CreatedAt == "" || !reflect.DeepEqual(history[0], wantYan) {
		t.Fatalf("owner reads committed send: got %+v, want %+v with a timestamp", history[0], wantYan)
	}
	reply := groupSend(t, mira, chatID, "3", newGroupDraft("Здравствуй, Ян"))
	checkGroupHistory(t, yan, messages+"?after=2", groupSeenAs(reply, "@yan"))

	mira.noContent(t, http.MethodDelete, member("@yan"))
	mira.noContent(t, http.MethodDelete, member("@yan"))
	checkGroupAbsent(t, yan, chatID)
	checkGroupRoster(t, otherYan, roster, "@mira", "@lev", "@yAn")
	yan.reject(t, http.MethodGet, roster, nil, http.StatusNotFound, "chat_unavailable")
	yan.reject(t, http.MethodPost, messages, yanDraft, http.StatusNotFound, "chat_unavailable")
	yan.reject(t, http.MethodPost, messages, newGroupDraft("Попытка после исключения"), http.StatusNotFound, "chat_unavailable")
	after := groupSend(t, mira, chatID, "4", newGroupDraft("После исключения"))
	for _, test := range []struct{ name, query string }{
		{"latest on reopening", ""},
		{"earlier page", "?before=3"},
		{"catch up after delayed signal", "?after=3"},
	} {
		t.Run(test.name, func(t *testing.T) {
			yan.reject(t, http.MethodGet, messages+test.query, nil, http.StatusNotFound, "chat_unavailable")
		})
	}
	checkGroupAbsent(t, yan, chatID)
	checkGroupList(t, otherYan, chatID, after.Body)
	checkGroupHistory(t, lev, messages+"?after=3", groupSeenAs(after, "@lev"))
	levReply := groupSend(t, lev, chatID, "5", newGroupDraft("Прочёл"))
	checkGroupHistory(t, mira, messages, before, wantYan, reply, after, groupSeenAs(levReply, "@mira"))
}

func groupTestApp(t *testing.T) *laravel.App {
	t.Helper()
	pool, databaseURL := testDatabase(t)
	root := t.TempDir()
	build := filepath.Join(root, "public", "build")
	if err := os.MkdirAll(build, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(build, "manifest.json"), []byte(`{"resources/js/app.tsx":{"file":"app-fixture.js"}}`), 0o644); err != nil {
		t.Fatal(err)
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
	for _, args := range [][]string{{"db:up"}, {"db:seed", "demo"}} {
		if err := app.Call(ctx, console.New(nil, io.Discard, io.Discard), args...); err != nil {
			t.Fatalf("group test setup %v: %v", args, err)
		}
	}
	execSQL(t, pool, "UPDATE users SET visibility = 'self' WHERE handle = '@mira'")
	execSQL(t, pool, "INSERT INTO users (handle, password_hash) SELECT '@lev', password_hash FROM users WHERE handle = '@yan'")
	return app
}

type groupSession struct {
	app    http.Handler
	jar    http.CookieJar
	handle string
	csrf   string
}

func signInToGroupTest(t *testing.T, app http.Handler, handle string) *groupSession {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	session := &groupSession{app: app, jar: jar, handle: handle}
	page := groupJSON[struct {
		Props struct {
			CSRFToken string `json:"csrf_token"`
		} `json:"props"`
	}](t, groupInertiaPage(t, session.request(t, http.MethodGet, "/", nil, http.StatusOK)))
	if page.Props.CSRFToken == "" {
		t.Fatalf("guest page for %s: expected a shared CSRF token", handle)
	}
	session.csrf = page.Props.CSRFToken
	login := groupJSON[struct {
		Handle    string `json:"handle"`
		CSRFToken string `json:"csrf_token"`
	}](t, session.request(t, http.MethodPost, "/api/session", map[string]string{
		"handle": handle, "password": seeders.DemoPassword,
	}, http.StatusOK))
	if login.Handle != handle || login.CSRFToken == "" {
		t.Fatalf("login: got handle %q and CSRF token present=%t, want %q and a token", login.Handle, login.CSRFToken != "", handle)
	}
	session.csrf = login.CSRFToken
	return session
}

func (session *groupSession) request(t *testing.T, method, path string, body any, status int) []byte {
	t.Helper()
	var data []byte
	if body != nil {
		var err error
		data, err = json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, "http://127.0.0.1:8000"+path, bytes.NewReader(data))
	if path == "/" {
		req.Header.Set("Accept", "text/html")
	} else {
		req.Header.Set("Accept", "application/json")
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if session.csrf != "" {
		req.Header.Set("X-CSRF-TOKEN", session.csrf)
	}
	for _, cookie := range session.jar.Cookies(req.URL) {
		req.AddCookie(cookie)
	}
	response := httptest.NewRecorder()
	session.app.ServeHTTP(response, req)
	session.jar.SetCookies(req.URL, response.Result().Cookies())
	if response.Code != status {
		t.Fatalf("%s %s as %s: status = %d, want %d; body = %s", method, path, session.handle, response.Code, status, response.Body)
	}
	return response.Body.Bytes()
}

func (session *groupSession) noContent(t *testing.T, method, path string) {
	t.Helper()
	if got := session.request(t, method, path, nil, http.StatusNoContent); len(got) != 0 {
		t.Fatalf("%s %s as %s: body = %q, want empty", method, path, session.handle, got)
	}
}

func (session *groupSession) reject(t *testing.T, method, path string, input any, status int, code string) {
	t.Helper()
	got := groupJSON[map[string]map[string]string](t, session.request(t, method, path, input, status))
	want := map[string]map[string]string{"error": {"code": code}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s %s as %s: body = %v, want %v", method, path, session.handle, got, want)
	}
}

func groupInertiaPage(t *testing.T, markup []byte) []byte {
	t.Helper()
	tokens := html.NewTokenizer(bytes.NewReader(markup))
	for kind := tokens.Next(); kind != html.ErrorToken; kind = tokens.Next() {
		if kind != html.StartTagToken {
			continue
		}
		element := tokens.Token()
		for _, attr := range element.Attr {
			if attr.Key != "data-page" {
				continue
			}
			if element.Data == "script" && tokens.Next() == html.TextToken {
				return tokens.Raw()
			}
			return []byte(attr.Val)
		}
	}
	t.Fatal("guest page: expected embedded Inertia page data")
	return nil
}

func groupJSON[T any](t *testing.T, data []byte) T {
	t.Helper()
	var result T
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("decode JSON response %q: %v", data, err)
	}
	return result
}

func checkGroupRoster(t *testing.T, session *groupSession, path string, handles ...string) {
	t.Helper()
	got := groupJSON[struct {
		Owner   string   `json:"owner_handle"`
		Members []string `json:"member_handles"`
	}](t, session.request(t, http.MethodGet, path, nil, http.StatusOK))
	slices.Sort(got.Members)
	slices.Sort(handles)
	if got.Owner != "@mira" || !slices.Equal(got.Members, handles) {
		t.Fatalf("roster as %s = owner %q, members %q; want owner @mira, members %q", session.handle, got.Owner, got.Members, handles)
	}
}

type groupChatRow struct {
	ChatID      string        `json:"chat_id"`
	Kind        string        `json:"kind"`
	Owner       string        `json:"owner_handle"`
	LastMessage *groupMessage `json:"last_message"`
}

func findGroup(t *testing.T, session *groupSession, chatID string) *groupChatRow {
	t.Helper()
	list := groupJSON[struct {
		Items []groupChatRow `json:"items"`
	}](t, session.request(t, http.MethodGet, "/api/chats", nil, http.StatusOK))
	for _, row := range list.Items {
		if row.ChatID == chatID {
			return &row
		}
	}
	return nil
}

func checkGroupAbsent(t *testing.T, session *groupSession, chatID string) {
	t.Helper()
	if row := findGroup(t, session, chatID); row != nil {
		t.Fatalf("list as %s includes group %s, want it absent", session.handle, chatID)
	}
}

func checkGroupList(t *testing.T, session *groupSession, chatID, preview string) {
	t.Helper()
	row := findGroup(t, session, chatID)
	if row == nil || row.Kind != "group" || row.Owner != "@mira" {
		t.Fatalf("list as %s: got %+v, want group %s owned by @mira", session.handle, row, chatID)
	}
	if preview == "" {
		if row.LastMessage != nil {
			t.Fatalf("empty group %s preview as %s = %+v, want null", chatID, session.handle, row.LastMessage)
		}
		return
	}
	if row.LastMessage == nil || row.LastMessage.Body != preview {
		t.Fatalf("group %s preview as %s = %+v, want %q", chatID, session.handle, row.LastMessage, preview)
	}
}

type groupDraft struct {
	Body        string `json:"body"`
	OperationID string `json:"operation_id"`
}

func newGroupDraft(body string) groupDraft {
	return groupDraft{Body: body, OperationID: uuid.NewString()}
}

type groupPerson struct {
	Handle string `json:"handle"`
}

type groupMessage struct {
	ChatID      string      `json:"chat_id"`
	Seq         string      `json:"seq"`
	Author      groupPerson `json:"author"`
	Body        string      `json:"body"`
	CreatedAt   string      `json:"created_at"`
	OperationID string      `json:"operation_id"`
}

func groupSend(t *testing.T, session *groupSession, chatID, seq string, draft groupDraft) groupMessage {
	t.Helper()
	sent := groupJSON[struct {
		Message groupMessage `json:"message"`
	}](t, session.request(t, http.MethodPost, "/api/chats/"+chatID+"/messages", draft, http.StatusCreated)).Message
	if sent.ChatID != chatID || sent.Seq != seq || sent.CreatedAt == "" || sent.Body != draft.Body ||
		sent.OperationID != draft.OperationID || sent.Author.Handle != session.handle {
		t.Fatalf("send as %s: got %+v, want chat %s position %s with a timestamp, author handle and draft %+v", session.handle, sent, chatID, seq, draft)
	}
	return sent
}

func groupSeenAs(message groupMessage, reader string) groupMessage {
	if reader != message.Author.Handle {
		message.OperationID = ""
	}
	return message
}

func groupHistory(t *testing.T, session *groupSession, path string) []groupMessage {
	t.Helper()
	return groupJSON[struct {
		Items []groupMessage `json:"items"`
	}](t, session.request(t, http.MethodGet, path, nil, http.StatusOK)).Items
}

func checkGroupHistory(t *testing.T, session *groupSession, path string, want ...groupMessage) {
	t.Helper()
	if got := groupHistory(t, session, path); !reflect.DeepEqual(got, want) {
		t.Fatalf("history at %s as %s: got %+v, want %+v", path, session.handle, got, want)
	}
}
