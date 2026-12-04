package feature_test

import (
	"database/sql"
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
	"strings"
	"testing"

	"github.com/google/uuid"
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/console"

	"github.com/2made1ra/kvak/bootstrap"
)

func TestAccountsHTTP(t *testing.T) {
	app, _ := accountApp(t)
	mira, second, guest := newAccountClient(app), newAccountClient(app), newAccountClient(app)
	mira.expectError(t, http.MethodGet, "/api/session", "", http.StatusUnauthorized, "unauthenticated")
	mira.loadGuestToken(t)
	second.loadGuestToken(t)

	const miraPassword = "Туман у реки 17"
	const otherPassword = "Свет над рекой 29"
	mira.register(t, "@mira", miraPassword)
	mira.expectError(t, http.MethodGet, "/api/session", "", http.StatusUnauthorized, "unauthenticated")
	second.expectError(t, http.MethodPost, "/api/accounts", credentials("@mira", otherPassword), http.StatusConflict, "handle_taken")
	second.register(t, "@miRa", otherPassword)
	for _, handle := range []string{"@7-mira", "@mira_7"} {
		second.register(t, handle, otherPassword)
	}
	for _, tc := range []struct {
		name string
		body string
	}{
		{"uppercase initial", credentials("@Mira", otherPassword)},
		{"hyphen initial", credentials("@-mira", otherPassword)},
		{"underscore initial", credentials("@_mira", otherPassword)},
		{"non-ASCII", credentials("@мира", otherPassword)},
		{"dot", credentials("@mi.ra", otherPassword)},
		{"trailing space", credentials("@mira ", otherPassword)},
		{"empty password", credentials("@new", "")},
		{"numeric password", `{"handle":"@new","password":29}`},
	} {
		t.Run("registration rejects "+tc.name, func(t *testing.T) {
			second.expectError(t, http.MethodPost, "/api/accounts", tc.body, http.StatusUnprocessableEntity, "invalid_input")
		})
	}

	guest.expectError(t, http.MethodGet, searchPath("@mira"), "", http.StatusUnauthorized, "unauthenticated")
	mira.expectError(t, http.MethodPost, "/api/session", credentials("@miRa", miraPassword), http.StatusUnauthorized, "invalid_credentials")
	mira.expectError(t, http.MethodPost, "/api/session", `{"handle":"@mira","password":null}`, http.StatusUnprocessableEntity, "invalid_input")
	miraSession := mira.login(t, "@mira", miraPassword)
	mira.expectJSON(t, http.MethodGet, "/api/session", "", http.StatusOK, miraSession)
	mira.expectJSON(t, http.MethodGet, searchPath("@miRa"), "", http.StatusOK, map[string]any{"items": []any{map[string]any{"handle": "@miRa"}}})
	mira.expectJSON(t, http.MethodGet, searchPath("@mi"), "", http.StatusOK, map[string]any{"items": []any{}})

	secondSession := second.login(t, "@miRa", otherPassword)
	if secondSession["channel_name"] == miraSession["channel_name"] {
		t.Fatal("separate authenticated clients got the same session channel")
	}
	sessionURL := accountOrigin()
	sessionURL.Path = "/api/session"
	sessionCookies := mira.cookies.Cookies(sessionURL)
	if len(sessionCookies) == 0 {
		t.Fatal("prepare stale session replay: got no cookies, want an authenticated cookie to replay")
	}
	previousToken := mira.csrf
	replay := func() *accountClient {
		client := newAccountClient(app)
		client.cookies.SetCookies(accountOrigin(), sessionCookies)
		client.csrf = previousToken
		return client
	}

	badCSRF := replay()
	badCSRF.csrf = "incorrect-csrf-token"
	badCSRF.expectError(t, http.MethodDelete, "/api/session", "", http.StatusForbidden, "csrf_failed")
	mira.expectJSON(t, http.MethodGet, "/api/session", "", http.StatusOK, miraSession)

	mira.expectText(t, http.MethodDelete, "/api/session", "", http.StatusNoContent, "")
	mira.expectError(t, http.MethodGet, "/api/session", "", http.StatusUnauthorized, "unauthenticated")
	replay().expectError(t, http.MethodGet, "/api/session", "", http.StatusUnauthorized, "unauthenticated")
	replay().expectError(t, http.MethodGet, searchPath("@miRa"), "", http.StatusUnauthorized, "unauthenticated")
	replay().expectError(t, http.MethodDelete, "/api/session", "", http.StatusUnauthorized, "unauthenticated")
	second.expectJSON(t, http.MethodGet, "/api/session", "", http.StatusOK, secondSession)
}

func accountApp(t *testing.T) (*laravel.App, *sql.DB) {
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
	if err := app.Call(app.Context(t.Context()), console.New(nil, io.Discard, io.Discard), "db:up"); err != nil {
		t.Fatalf("migrate the isolated PostgreSQL schema: %v", err)
	}
	return app, pool
}

type accountClient struct {
	app     http.Handler
	cookies *cookiejar.Jar
	csrf    string
}

func accountOrigin() *url.URL {
	return &url.URL{Scheme: "http", Host: "127.0.0.1:8000"}
}

func newAccountClient(app http.Handler) *accountClient {
	jar, _ := cookiejar.New(nil)
	return &accountClient{app: app, cookies: jar}
}

func (c *accountClient) request(t *testing.T, method, path, body string, status int, pageVisit bool) string {
	t.Helper()
	req := httptest.NewRequest(method, accountOrigin().String()+path, strings.NewReader(body)).WithContext(t.Context())
	if pageVisit {
		req.Header.Set("Accept", "text/html")
	} else {
		req.Header.Set("Accept", "application/json")
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.csrf != "" {
		req.Header.Set("X-CSRF-TOKEN", c.csrf)
	}
	for _, cookie := range c.cookies.Cookies(req.URL) {
		req.AddCookie(cookie)
	}
	resp := httptest.NewRecorder()
	c.app.ServeHTTP(resp, req)
	c.cookies.SetCookies(req.URL, resp.Result().Cookies())
	if resp.Code != status {
		t.Fatalf("%s %s status = %d, want %d", method, path, resp.Code, status)
	}
	if status >= 200 && status < 300 && strings.HasPrefix(path, "/api/") {
		cacheControl := strings.Join(resp.Header().Values("Cache-Control"), ",")
		directives := strings.Split(strings.ToLower(cacheControl), ",")
		for i := range directives {
			directives[i] = strings.TrimSpace(directives[i])
		}
		if !slices.Contains(directives, "private") || !slices.Contains(directives, "no-store") {
			t.Fatalf("%s %s Cache-Control = %q, want private and no-store directives", method, path, cacheControl)
		}
	}
	return resp.Body.String()
}

func (c *accountClient) loadGuestToken(t *testing.T) {
	t.Helper()
	body := c.request(t, http.MethodGet, "/", "", http.StatusOK, true)
	_, script, found := strings.Cut(body, `<script data-page="`)
	if !found {
		t.Fatal("GET / guest HTML: want an embedded Inertia page script")
	}
	_, script, found = strings.Cut(script, `" type="application/json">`)
	if !found {
		t.Fatal("GET / guest HTML: want an application/json Inertia page script")
	}
	payload, _, found := strings.Cut(script, "</script>")
	if !found {
		t.Fatal("GET / guest HTML: want a closing Inertia page script tag")
	}
	var page struct {
		Props struct {
			CSRF string `json:"csrf_token"`
		} `json:"props"`
	}
	if err := json.Unmarshal([]byte(payload), &page); err != nil || page.Props.CSRF == "" {
		t.Fatalf("GET / guest Inertia props: want non-empty csrf_token, decode error = %v", err)
	}
	c.csrf = page.Props.CSRF
}

func (c *accountClient) register(t *testing.T, handle, password string) {
	t.Helper()
	c.expectJSON(t, http.MethodPost, "/api/accounts", credentials(handle, password), http.StatusCreated, map[string]any{"handle": handle})
}

func (c *accountClient) login(t *testing.T, handle, password string) map[string]any {
	t.Helper()
	body := c.request(t, http.MethodPost, "/api/session", credentials(handle, password), http.StatusOK, false)
	var session map[string]any
	if err := json.Unmarshal([]byte(body), &session); err != nil {
		t.Fatalf("login for %s: decode session JSON: %v", handle, err)
	}
	channel, _ := session["channel_name"].(string)
	token, _ := session["csrf_token"].(string)
	gotHandle, _ := session["handle"].(string)
	const prefix = "private-session."
	_, channelErr := uuid.Parse(strings.TrimPrefix(channel, prefix))
	if len(session) != 3 || gotHandle != handle || !strings.HasPrefix(channel, prefix) || channelErr != nil || token == "" || token == c.csrf {
		t.Fatalf("login for %s: got %d fields, handle %q, valid channel %t and fresh CSRF token %t, want 3 fields and exact handle, valid channel and fresh CSRF token", handle, len(session), gotHandle, strings.HasPrefix(channel, prefix) && channelErr == nil, token != "" && token != c.csrf)
	}
	c.csrf = token
	return session
}

func credentials(handle, password string) string {
	body, _ := json.Marshal(map[string]string{"handle": handle, "password": password})
	return string(body)
}

func searchPath(handle string) string {
	return "/api/users?handle=" + url.QueryEscape(handle)
}

func (c *accountClient) expectJSON(t *testing.T, method, path, body string, status int, want any) {
	t.Helper()
	raw := c.request(t, method, path, body, status, false)
	var got any
	if err := json.Unmarshal([]byte(raw), &got); err != nil {
		t.Fatalf("%s %s: decode JSON response: %v", method, path, err)
	}
	if !reflect.DeepEqual(got, want) {
		if path == "/api/session" {
			t.Fatalf("%s %s: session JSON differs from expected public fields or values", method, path)
		}
		t.Fatalf("%s %s JSON = %#v, want %#v", method, path, got, want)
	}
}

func (c *accountClient) expectError(t *testing.T, method, path, body string, status int, code string) {
	t.Helper()
	c.expectJSON(t, method, path, body, status, map[string]any{"error": map[string]any{"code": code}})
}

func (c *accountClient) expectText(t *testing.T, method, path, body string, status int, want string) {
	t.Helper()
	if got := c.request(t, method, path, body, status, false); got != want {
		t.Fatalf("%s %s body = %q, want %q", method, path, got, want)
	}
}
