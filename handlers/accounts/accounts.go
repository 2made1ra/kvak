package accounts

import (
	"context"
	"errors"
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/models"
)

func Register(r *web.Request) *web.Response {
	if !CheckCSRF(r) {
		return Error(http.StatusForbidden, "csrf_failed")
	}
	input, ok := readCredentials(r)
	if !ok {
		return Error(http.StatusUnprocessableEntity, "invalid_input")
	}
	switch err := models.CreateAccount(r.Context(), input.handle, input.password); {
	case errors.Is(err, models.ErrHandleTaken):
		return Error(http.StatusConflict, "handle_taken")
	case err != nil:
		return TemporaryFailure(r, "register account", err)
	}
	return web.Created(map[string]string{"handle": input.handle})
}

func Login(r *web.Request) *web.Response {
	if !CheckCSRF(r) {
		return Error(http.StatusForbidden, "csrf_failed")
	}
	input, ok := readCredentials(r)
	if !ok {
		return Error(http.StatusUnprocessableEntity, "invalid_input")
	}

	user, err := models.Authenticate(r.Context(), input.handle, input.password)
	if err != nil {
		return TemporaryFailure(r, "validate login", err)
	}
	if user == nil {
		return Error(http.StatusUnauthorized, "invalid_credentials")
	}
	if err := auth.Login(r, user, false); err != nil {
		return TemporaryFailure(r, "start session", err)
	}
	// ResponsePolicy fills the JSON response after Laravel persists the session.
	return web.Text("")
}

func ShowSession(r *web.Request) *web.Response {
	reader, err := ReadSnapshot(r.Context(), func(ctx context.Context) (Reader, error) {
		return Current(ctx, r)
	})
	if err != nil {
		return SessionFailure(r, "read session", err)
	}
	if r.URL.RawQuery != "" {
		return Error(http.StatusUnprocessableEntity, "invalid_input")
	}
	return sessionResponse(r, reader)
}

func Logout(r *web.Request) *web.Response {
	if _, err := Current(r.Context(), r); err != nil {
		return SessionFailure(r, "read session for logout", err)
	}
	if !CheckCSRF(r) {
		return Error(http.StatusForbidden, "csrf_failed")
	}
	if !noCommandBody(r) {
		return Error(http.StatusUnprocessableEntity, "invalid_input")
	}
	r.Session().Invalidate()
	return web.NoContent()
}

type credentials struct {
	handle   string
	password string
}

func readCredentials(r *web.Request) (credentials, bool) {
	input, ok := ReadStrings(r, "handle", "password")
	if !ok || !ValidHandle(input["handle"]) || input["password"] == "" {
		return credentials{}, false
	}
	return credentials{handle: input["handle"], password: input["password"]}, true
}
