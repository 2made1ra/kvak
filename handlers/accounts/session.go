package accounts

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"time"

	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/session"
	"go.laravel.com/web"
)

var ErrUnauthenticated = errors.New("session is not active")

type Reader struct {
	UserID      int64
	Handle      string
	ChannelName string
}

type Session struct {
	Handle      string `json:"handle"`
	ChannelName string `json:"channel_name"`
	CSRFToken   string `json:"csrf_token"`
}

// Current resolves the request's authenticated reader through ctx's database view.
func Current(ctx context.Context, r *web.Request) (Reader, error) {
	if !r.HasSession() {
		return Reader{}, ErrUnauthenticated
	}
	id, _ := r.Session().Value[string](session.UserIDKey)
	userID, err := strconv.ParseInt(id, 10, 64)
	if err != nil || userID <= 0 {
		return Reader{}, ErrUnauthenticated
	}

	lifetime := config.From(ctx).Session.Lifetime
	var reader Reader
	err = db.From(ctx).QueryRowContext(ctx, `
		SELECT u.id, u.handle, 'private-session.' || s.channel_id::text
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.id = $1 AND s.user_id = $2
		  AND s.last_activity >= CURRENT_TIMESTAMP - ($3::bigint * interval '1 second')
	`, r.Session().ID(), userID, int64(lifetime/time.Second)).Scan(
		&reader.UserID, &reader.Handle, &reader.ChannelName,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Reader{}, ErrUnauthenticated
	}
	return reader, err
}

// ReadSnapshot starts a repeatable-read snapshot for session, access and data
// checks. The caller of an existing transaction supplies its isolation level.
func ReadSnapshot[T any](ctx context.Context, read func(context.Context) (T, error)) (T, error) {
	if db.InTransaction(ctx) {
		return read(ctx)
	}
	return db.TransactionValue(ctx, func(ctx context.Context) (T, error) {
		if _, err := db.From(ctx).ExecContext(ctx, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); err != nil {
			var zero T
			return zero, err
		}
		return read(ctx)
	})
}

// CheckCSRF checks the only CSRF credential accepted by the JSON API.
func CheckCSRF(r *web.Request) bool {
	headers := r.Header.Values("X-CSRF-TOKEN")
	return r.HasSession() && len(headers) == 1 && headers[0] != "" &&
		subtle.ConstantTimeCompare([]byte(headers[0]), []byte(r.Session().Token())) == 1
}

func sessionResponse(r *web.Request, reader Reader) *web.Response {
	return web.JSON(Session{
		Handle:      reader.Handle,
		ChannelName: reader.ChannelName,
		CSRFToken:   r.Session().Token(),
	})
}

// ResponsePolicy runs outside StartSession so a successful login can report
// the channel of the session row that Laravel just saved.
type ResponsePolicy struct{}

func (ResponsePolicy) Handle(r *web.Request, next web.Next) *web.Response {
	res := next(r)
	switch {
	case r.Is("api/session") && r.Method == http.MethodPost && res.Status == http.StatusOK:
		reader, err := Current(r.Context(), r)
		if err != nil {
			res = TemporaryFailure(r, "read newly saved session", err)
			res.WithoutCookie(config.From(r).Session.Cookie)
		} else {
			login := sessionResponse(r, reader)
			res.Body = login.Body
			res.Header.Set("Content-Type", login.Header.Get("Content-Type"))
		}
	case r.Is("api/session") && r.Method == http.MethodDelete && res.Status == http.StatusNoContent:
		res.WithoutCookie(config.From(r).Session.Cookie)
	case r.Is("api/*", "broadcasting/auth") && res.Status >= http.StatusInternalServerError:
		failure := Error(http.StatusServiceUnavailable, "temporarily_unavailable")
		res.Status = failure.Status
		res.Body = failure.Body
		res.Header.Set("Content-Type", failure.Header.Get("Content-Type"))
	}

	return res.WithHeader("Cache-Control", "private, no-store")
}

func SharedProps(r *web.Request) (inertia.Props, error) {
	return inertia.Props{"csrf_token": inertia.Always(r.Session().Token())}, nil
}
