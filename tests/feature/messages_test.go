package feature_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/2made1ra/kvak/bootstrap"
	"github.com/2made1ra/kvak/database/seeders"
	"github.com/google/uuid"
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/console"
)

var directMessages = "/api/chats/" + strconv.FormatInt(seeders.DemoDirectID, 10) + "/messages"
var groupMessages = "/api/chats/" + strconv.FormatInt(seeders.DemoGroupID, 10) + "/messages"

type sentMessage struct {
	ChatID      string            `json:"chat_id"`
	Seq         string            `json:"seq"`
	Author      map[string]string `json:"author"`
	Body        string            `json:"body"`
	CreatedAt   string            `json:"created_at"`
	OperationID json.RawMessage   `json:"operation_id"`
}

type historyPage struct {
	Items      []sentMessage `json:"items"`
	NextBefore *string       `json:"next_before"`
	Through    string        `json:"through"`
}

// Example 5. A lost acknowledgement and a later identical-text send are different operations.
func TestMessagesRetryAfterLostAcknowledgement(t *testing.T) {
	f := newMessagesFixture(t)
	mira, yan := f.login(t, "@mira"), f.login(t, "@yan")
	operation := uuid.NewString()
	const body = "Увидимся после пары"

	// Discard the response before the sender reads any acknowledgement.
	mira.request(t, http.MethodPost, directMessages, sendInput(operation, body))
	committed := yan.history(t, directMessages+"?after=1", "2", nil, "2").Items[0]
	if committed.Body != body || committed.OperationID != nil ||
		!reflect.DeepEqual(committed.Author, map[string]string{
			"handle": "@mira", "display_name": "Мира", "about": "Учусь на первом курсе",
		}) {
		t.Fatalf("recipient's committed message before retry: got %+v, want text %q, public author and no operation_id", committed, body)
	}

	retry := mira.send(t, directMessages, operation, body, http.StatusOK)
	want := committed
	want.OperationID = encodedOperation(operation)
	if !reflect.DeepEqual(retry, want) {
		t.Fatalf("retry acknowledgement: got %+v, want the committed row %+v", retry, want)
	}
	assertAPIError(t, mira.request(t, http.MethodPost, directMessages, sendInput(operation, "Другой текст")),
		http.StatusConflict, "operation_conflict")
	secondOp := uuid.NewString()
	second := mira.send(t, directMessages, secondOp, body, http.StatusCreated)
	if second.Seq != "3" {
		t.Fatalf("independent identical-text send position: got %q, want 3", second.Seq)
	}

	sender := mira.history(t, directMessages+"?after=1", "3", nil, "2", "3").Items
	recipient := yan.history(t, directMessages+"?after=1", "3", nil, "2", "3").Items
	if !reflect.DeepEqual(sender, []sentMessage{retry, second}) {
		t.Fatalf("sender history after retry and new send: got %+v, want %+v", sender, []sentMessage{retry, second})
	}
	second.OperationID = nil
	if !reflect.DeepEqual(recipient, []sentMessage{committed, second}) {
		t.Fatalf("recipient history after retry and new send: got %+v, want %+v", recipient, []sentMessage{committed, second})
	}
}

// Example 5. Hold one recovery pass at its original upper boundary while new messages commit.
func TestMessagesHistoryAcrossRecoveryAndRestart(t *testing.T) {
	f := newMessagesFixture(t)
	// Keep the seeded activity earlier than any new send regardless of the host clock.
	execSQL(t, f.pool, "UPDATE chats SET last_activity_at = last_activity_at - interval '5 years'")
	execSQL(t, f.pool, "UPDATE messages SET created_at = created_at - interval '5 years'")
	mira, yan := f.login(t, "@mira"), f.login(t, "@yan")
	b, c := mira.send(t, groupMessages, uuid.NewString(), "Б", http.StatusCreated),
		mira.send(t, groupMessages, uuid.NewString(), "В", http.StatusCreated)
	first := yan.history(t, groupMessages+"?limit=1", "3", seqPtr("3"), "3")
	recover := yan.history(t, groupMessages+"?after=1&limit=1", "3", nil, "2")
	d := mira.send(t, groupMessages, uuid.NewString(), "Г", http.StatusCreated)

	older := yan.history(t, groupMessages+"?before=3&limit=2", "", nil, "1", "2")
	fixed := yan.history(t, groupMessages+"?after=2&through="+recover.Through+"&limit=1", "3", nil, "3")
	resumed := yan.history(t, groupMessages+"?after=2&limit=1", "4", nil, "3")
	last := yan.history(t, groupMessages+"?after=3&through="+resumed.Through+"&limit=1", "4", nil, "4")
	for _, message := range []*sentMessage{&b, &c, &d} {
		message.OperationID = nil
	}
	for _, check := range []struct {
		operation string
		got       sentMessage
		want      sentMessage
	}{
		{"latest before another send", first.Items[0], c},
		{"first recovery page", recover.Items[0], b},
		{"older page after delivery", older.Items[1], b},
		{"fixed upper boundary", fixed.Items[0], c},
		{"first page after a second connection", resumed.Items[0], c},
		{"second page after a second connection", last.Items[0], d},
	} {
		if !reflect.DeepEqual(check.got, check.want) {
			t.Errorf("%s: got %+v, want %+v", check.operation, check.got, check.want)
		}
	}

	savedSender := mira.history(t, groupMessages, "4", nil, "1", "2", "3", "4")
	savedRecipient := yan.history(t, groupMessages, "4", nil, "1", "2", "3", "4")
	yan.requireTopPreview(t, d)
	direct := mira.send(t, directMessages, uuid.NewString(), "В другом чате", http.StatusCreated)
	f.restart(t)
	yan.requireTopPreview(t, direct)
	gotDirect := yan.history(t, directMessages+"?after=1", "2", nil, "2").Items[0]
	direct.OperationID = nil
	if !reflect.DeepEqual(gotDirect, direct) {
		t.Errorf("open newer conversation after reading its preview: got %+v, want %+v", gotDirect, direct)
	}
	for _, check := range []struct {
		label   string
		session messageSession
		saved   historyPage
	}{
		{"sender", mira, savedSender}, {"recipient", yan, savedRecipient},
	} {
		newer := check.session.history(t, groupMessages+"?limit=2", "4", seqPtr("3"), "3", "4")
		earlier := check.session.history(t, groupMessages+"?before="+*newer.NextBefore+"&limit=2", "", nil, "1", "2")
		if got := append(earlier.Items, newer.Items...); !reflect.DeepEqual(got, check.saved.Items) {
			t.Errorf("%s history after app restart: got %+v, want %+v", check.label, got, check.saved.Items)
		}
	}
}

// Examples 2 and 4. An outsider and a removed member cannot read or send, even with an old cursor or operation.
func TestMessagesAccessAfterRevocation(t *testing.T) {
	f := newMessagesFixture(t)
	mira, yan, outsider := f.login(t, "@mira"), f.login(t, "@yan"), f.login(t, "@miRa")
	subscribe := map[string]string{"socket_id": "513.42", "channel_name": yan.channel}
	own := yan.request(t, http.MethodPost, "/broadcasting/auth", subscribe)
	requireStatus(t, own, http.StatusOK)
	var authorization map[string]string
	decodeResponse(t, own, &authorization)
	if len(authorization) != 1 || authorization["auth"] == "" {
		t.Fatal("own channel authorization: want one nonempty auth field")
	}
	assertAPIError(t, outsider.request(t, http.MethodPost, "/broadcasting/auth", subscribe),
		http.StatusForbidden, "channel_forbidden")

	const denied = "Текст закрытой группы"
	operation := uuid.NewString()
	yan.send(t, groupMessages, operation, "Запись до исключения", http.StatusCreated)
	removeMember := "/api/groups/" + strconv.FormatInt(seeders.DemoGroupID, 10) + "/members/%40yan"
	requireStatus(t, mira.request(t, http.MethodDelete, removeMember, nil), http.StatusNoContent)
	mira.send(t, groupMessages, uuid.NewString(), denied, http.StatusCreated)
	for _, test := range []struct {
		name    string
		session messageSession
		method  string
		path    string
		body    any
	}{
		{"outsider reads direct", outsider, http.MethodGet, directMessages, nil},
		{"outsider writes direct", outsider, http.MethodPost, directMessages, sendInput(uuid.NewString(), denied)},
		{"outsider reads group", outsider, http.MethodGet, groupMessages, nil},
		{"outsider writes group", outsider, http.MethodPost, groupMessages, sendInput(uuid.NewString(), denied)},
		{"removed member reads group", yan, http.MethodGet, groupMessages, nil},
		{"removed member uses old cursor", yan, http.MethodGet, groupMessages + "?after=2", nil},
		{"removed member writes group", yan, http.MethodPost, groupMessages, sendInput(uuid.NewString(), denied)},
		{"removed member retries original group send", yan, http.MethodPost, groupMessages, sendInput(operation, "Запись до исключения")},
	} {
		t.Run(test.name, func(t *testing.T) {
			assertAPIError(t, test.session.request(t, test.method, test.path, test.body), http.StatusNotFound, "chat_unavailable")
		})
	}
	mira.history(t, groupMessages, "3", nil, "1", "2", "3")

	stale := yan.copyCookies(t)
	requireStatus(t, yan.request(t, http.MethodDelete, "/api/session", nil), http.StatusNoContent)
	assertAPIError(t, stale.copyCookies(t).request(t, http.MethodPost, "/broadcasting/auth", subscribe),
		http.StatusUnauthorized, "unauthenticated")
	assertAPIError(t, stale.copyCookies(t).request(t, http.MethodGet, directMessages, nil),
		http.StatusUnauthorized, "unauthenticated")
	assertAPIError(t, stale.copyCookies(t).request(t, http.MethodPost, directMessages, sendInput(uuid.NewString(), denied)),
		http.StatusUnauthorized, "unauthenticated")
}

// Example 5. A failure while enqueueing must roll back the send and leave its key reusable.
func TestMessagesRollbackOnOutboxFailure(t *testing.T) {
	f := newMessagesFixture(t)
	mira, yan := f.login(t, "@mira"), f.login(t, "@yan")
	execSQL(t, f.pool, `
		CREATE FUNCTION fail_message_notification() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'fixture outbox write failed'; END; $$;
		CREATE TRIGGER fail_message_notification BEFORE INSERT ON notification_jobs
		FOR EACH ROW EXECUTE FUNCTION fail_message_notification()
	`)
	const body = "Вымышленная личная переписка"
	operation := uuid.NewString()
	f.logs.Reset()
	assertAPIError(t, mira.request(t, http.MethodPost, directMessages, sendInput(operation, body)),
		http.StatusServiceUnavailable, "temporarily_unavailable")

	logged := f.logs.String()
	for _, sensitive := range []struct{ name, value string }{
		{"message text", body}, {"password", seeders.DemoPassword}, {"CSRF token", mira.csrf},
	} {
		if sensitive.value != "" && strings.Contains(logged, sensitive.value) {
			t.Errorf("diagnostic log contains %s", sensitive.name)
		}
	}
	origin, err := url.Parse(messagesOrigin)
	if err != nil {
		t.Fatal(err)
	}
	for _, cookie := range mira.jar.Cookies(origin) {
		if cookie.Value != "" && strings.Contains(logged, cookie.Value) {
			t.Error("diagnostic log contains a session cookie value")
		}
	}
	lowerLog := strings.ToLower(logged)
	hasOperation := strings.Contains(lowerLog, "send") || strings.Contains(lowerLog, "отправ")
	hasReason := strings.Contains(lowerLog, "outbox") || strings.Contains(lowerLog, "notification_jobs") ||
		strings.Contains(lowerLog, "enqueue") || strings.Contains(lowerLog, "очеред") || strings.Contains(lowerLog, "sqlstate")
	if !hasOperation || !hasReason {
		t.Errorf("diagnostic log: got operation present %t and storage cause present %t, want both true", hasOperation, hasReason)
	}

	yan.history(t, directMessages+"?after=1", "1", nil)
	execSQL(t, f.pool, "DROP TRIGGER fail_message_notification ON notification_jobs")
	created := mira.send(t, directMessages, operation, body, http.StatusCreated)
	visible := yan.history(t, directMessages+"?after=1", "2", nil, "2").Items[0]
	created.OperationID = nil
	if !reflect.DeepEqual(visible, created) {
		t.Fatalf("history after successful retry: got %+v, want %+v", visible, created)
	}
}

type messagesFixture struct {
	pool    *sql.DB
	options laravel.Options
	app     *laravel.App
	logs    bytes.Buffer
}

func newMessagesFixture(t *testing.T) *messagesFixture {
	t.Helper()
	pool, dsn := testDatabase(t)
	f := &messagesFixture{pool: pool, options: bootstrap.Options()}
	root := t.TempDir()
	build := filepath.Join(root, "public", "build")
	if err := os.MkdirAll(build, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(build, "manifest.json"),
		[]byte(`{"resources/js/app.tsx":{"file":"app-fixture.js"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	f.options.Env = config.NewEnv(map[string]string{
		"APP_BASE_PATH": root, "APP_ENV": "testing",
		"APP_KEY":      "base64:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
		"DATABASE_URL": dsn, "SESSION_DRIVER": "database",
		"CACHE_STORE": "database", "QUEUE_CONNECTION": "database", "BCRYPT_ROUNDS": "4",
		"BROADCAST_CONNECTION": "reverb", "REVERB_APP_ID": "fixture-app",
		"REVERB_APP_KEY": "fixture-key", "REVERB_APP_SECRET": "fixture-secret",
	})
	f.options.Logger = slog.New(slog.NewTextHandler(&f.logs, nil))
	f.restart(t)
	t.Cleanup(func() {
		if f.app != nil {
			if err := f.app.Close(); err != nil {
				t.Errorf("close application: %v", err)
			}
		}
	})
	ctx := f.app.Context(t.Context())
	for _, args := range [][]string{{"db:up"}, {"db:seed", "demo"}} {
		if err := f.app.Call(ctx, console.New(nil, io.Discard, io.Discard), args...); err != nil {
			t.Fatalf("%v on isolated fixture: %v", args, err)
		}
	}
	return f
}

func (f *messagesFixture) restart(t *testing.T) {
	t.Helper()
	if f.app != nil {
		err := f.app.Close()
		f.app = nil
		if err != nil {
			t.Fatalf("close app before restart: %v", err)
		}
	}
	app, err := laravel.New(f.options)
	if err != nil {
		t.Fatalf("start app with fixture database: %v", err)
	}
	f.app = app
}

const messagesOrigin = "http://127.0.0.1:8000"

type messageSession struct {
	fixture *messagesFixture
	jar     http.CookieJar
	csrf    string
	channel string
}

func (f *messagesFixture) login(t *testing.T, handle string) messageSession {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	s := messageSession{fixture: f, jar: jar}
	page := s.request(t, http.MethodGet, "/", nil)
	requireStatus(t, page, http.StatusOK)
	var initial struct {
		Props struct {
			CSRF        string `json:"csrf_token"`
			InertiaCSRF string `json:"csrfToken"`
		} `json:"props"`
	}
	_, pageScript, found := bytes.Cut(page.Body.Bytes(), []byte(`<script data-page="`))
	if !found {
		t.Fatal("guest page: want the Inertia page data script")
	}
	_, pageScript, found = bytes.Cut(pageScript, []byte(">"))
	if !found {
		t.Fatal("guest page: want the end of the Inertia page data script opening tag")
	}
	payload, _, found := bytes.Cut(pageScript, []byte("</script>"))
	if !found {
		t.Fatal("guest page: want the Inertia page data script closing tag")
	}
	if err := json.Unmarshal(payload, &initial); err != nil {
		t.Fatalf("decode guest Inertia page data: %v", err)
	}
	s.csrf = initial.Props.CSRF
	if s.csrf == "" {
		s.csrf = initial.Props.InertiaCSRF
	}
	if s.csrf == "" {
		t.Fatalf("login setup for %s: want a guest CSRF token in the shared page props", handle)
	}
	result := s.request(t, http.MethodPost, "/api/session", map[string]string{"handle": handle, "password": seeders.DemoPassword})
	requireStatus(t, result, http.StatusOK)
	var loggedIn struct {
		Handle  string `json:"handle"`
		CSRF    string `json:"csrf_token"`
		Channel string `json:"channel_name"`
	}
	decodeResponse(t, result, &loggedIn)
	if loggedIn.Handle != handle || loggedIn.CSRF == "" || !strings.HasPrefix(loggedIn.Channel, "private-session.") {
		t.Fatalf("login %s: got handle %q, token present %t, channel %q, want matching handle, token and private session channel",
			handle, loggedIn.Handle, loggedIn.CSRF != "", loggedIn.Channel)
	}
	s.csrf, s.channel = loggedIn.CSRF, loggedIn.Channel
	return s
}

func (s messageSession) request(t *testing.T, method, path string, input any) *httptest.ResponseRecorder {
	t.Helper()
	var payload []byte
	if input != nil {
		var err error
		payload, err = json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	req := httptest.NewRequestWithContext(ctx, method, messagesOrigin+path, bytes.NewReader(payload))
	req.Header.Set("Accept", "application/json")
	if path == "/" {
		req.Header.Set("Accept", "text/html")
	}
	if input != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if s.csrf != "" {
		req.Header.Set("X-CSRF-TOKEN", s.csrf)
	}
	for _, cookie := range s.jar.Cookies(req.URL) {
		req.AddCookie(cookie)
	}
	res := httptest.NewRecorder()
	s.fixture.app.ServeHTTP(res, req)
	result := res.Result()
	result.Request = req
	s.jar.SetCookies(req.URL, result.Cookies())
	return res
}

func (s messageSession) copyCookies(t *testing.T) messageSession {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	origin := &url.URL{Scheme: "http", Host: "127.0.0.1:8000", Path: "/"}
	jar.SetCookies(origin, s.jar.Cookies(origin))
	s.jar = jar
	return s
}

func encodedOperation(operation string) json.RawMessage {
	return json.RawMessage(strconv.Quote(operation))
}

func sendInput(operation, body string) map[string]string {
	return map[string]string{"operation_id": operation, "body": body}
}

func (s messageSession) send(t *testing.T, path, operation, body string, status int) sentMessage {
	t.Helper()
	res := s.request(t, http.MethodPost, path, sendInput(operation, body))
	requireStatus(t, res, status)
	var data struct {
		Message sentMessage `json:"message"`
	}
	decodeResponse(t, res, &data)
	msg := data.Message
	chatID := strings.Split(path, "/")[3]
	_, timeErr := time.Parse(time.RFC3339Nano, msg.CreatedAt)
	if msg.ChatID != chatID || msg.Body != body || string(msg.OperationID) != string(encodedOperation(operation)) || timeErr != nil || !strings.HasSuffix(msg.CreatedAt, "Z") {
		t.Fatalf("send to chat %s: got %+v, want this chat, body %q, operation %s and UTC timestamp", chatID, msg, body, operation)
	}
	return msg
}

func (s messageSession) requireTopPreview(t *testing.T, want sentMessage) {
	t.Helper()
	res := s.request(t, http.MethodGet, "/api/chats", nil)
	requireStatus(t, res, http.StatusOK)
	var list struct {
		Items []struct {
			ChatID      string      `json:"chat_id"`
			LastMessage sentMessage `json:"last_message"`
		} `json:"items"`
	}
	decodeResponse(t, res, &list)
	chatID := want.ChatID
	want.ChatID = ""
	want.OperationID = nil
	if len(list.Items) != 2 || list.Items[0].ChatID != chatID || !reflect.DeepEqual(list.Items[0].LastMessage, want) {
		t.Fatalf("first preview in two-chat list: got %+v, want chat %s with preview %+v", list.Items, chatID, want)
	}
}

func (s messageSession) history(t *testing.T, path, through string, before *string, seqs ...string) historyPage {
	t.Helper()
	res := s.request(t, http.MethodGet, path, nil)
	requireStatus(t, res, http.StatusOK)
	var page historyPage
	decodeResponse(t, res, &page)
	gotSeqs := make([]string, 0, len(page.Items))
	for _, message := range page.Items {
		gotSeqs = append(gotSeqs, message.Seq)
	}
	if page.Items == nil || strings.Join(gotSeqs, ",") != strings.Join(seqs, ",") ||
		page.Through != through || !reflect.DeepEqual(page.NextBefore, before) {
		t.Fatalf("GET %s: got %s, want positions %v, through %q and next_before %s",
			path, res.Body.String(), seqs, through, cursorLabel(before))
	}
	return page
}

func seqPtr(seq string) *string { return &seq }

func cursorLabel(value *string) string {
	if value == nil {
		return "null or absent as applicable"
	}
	return *value
}

func assertAPIError(t *testing.T, res *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	requireStatus(t, res, status)
	var data map[string]map[string]string
	decodeResponse(t, res, &data)
	want := map[string]map[string]string{"error": {"code": code}}
	if !reflect.DeepEqual(data, want) {
		t.Fatalf("HTTP error: got %s, want %v", res.Body.String(), want)
	}
}

func requireStatus(t *testing.T, res *httptest.ResponseRecorder, want int) {
	t.Helper()
	if res.Code != want {
		request := res.Result().Request
		t.Fatalf("%s %s: got HTTP %d, want %d, body %s", request.Method, request.URL.RequestURI(), res.Code, want, res.Body.String())
	}
}

func decodeResponse(t *testing.T, res *httptest.ResponseRecorder, target any) {
	t.Helper()
	if err := json.Unmarshal(res.Body.Bytes(), target); err != nil {
		t.Fatalf("decode HTTP response %s: %v", res.Body.String(), err)
	}
}
