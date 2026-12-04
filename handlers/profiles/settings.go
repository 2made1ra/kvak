package profiles

import (
	"context"
	"errors"
	"net/http"

	"go.laravel.com/db"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
	"github.com/2made1ra/kvak/models"
)

var (
	errNotOwner = errors.New("profile belongs to another account")
	errCSRF     = errors.New("CSRF token does not match")
)

func ShowSettings(r *web.Request) *web.Response {
	settings, err := accounts.ReadSnapshot(r.Context(), func(ctx context.Context) (models.Settings, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return models.Settings{}, err
		}
		if err := checkOwner(reader, r.PathValue("handle")); err != nil {
			return models.Settings{}, err
		}
		if r.URL.RawQuery != "" {
			return models.Settings{}, errInvalidInput
		}
		return models.ReadSettings(ctx, reader.UserID)
	})
	return settingsResponse(r, "read profile settings", settings, err)
}

func UpdateSettings(r *web.Request) *web.Response {
	settings, err := db.TransactionValue(r.Context(), func(ctx context.Context) (models.Settings, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return models.Settings{}, err
		}
		if !accounts.CheckCSRF(r) {
			return models.Settings{}, errCSRF
		}
		if err := checkOwner(reader, r.PathValue("handle")); err != nil {
			return models.Settings{}, err
		}
		input, ok := accounts.ReadStrings(r, "display_name", "about", "visibility")
		if !ok || !validVisibility(input["visibility"]) {
			return models.Settings{}, errInvalidInput
		}
		return models.SaveSettings(ctx, reader.UserID, models.Settings{
			DisplayName: input["display_name"],
			About:       input["about"],
			Visibility:  input["visibility"],
		})
	})
	return settingsResponse(r, "update profile settings", settings, err)
}

func checkOwner(reader accounts.Reader, handle string) error {
	if !accounts.ValidHandle(handle) {
		return errInvalidInput
	}
	if reader.Handle != handle {
		return errNotOwner
	}
	return nil
}

func validVisibility(visibility string) bool {
	switch visibility {
	case "self", "everyone", "shared_groups":
		return true
	}
	return false
}

func settingsResponse(r *web.Request, operation string, settings models.Settings, err error) *web.Response {
	switch {
	case errors.Is(err, errNotOwner):
		return accounts.Error(http.StatusForbidden, "not_owner")
	case errors.Is(err, errCSRF):
		return accounts.Error(http.StatusForbidden, "csrf_failed")
	case errors.Is(err, errInvalidInput):
		return accounts.Error(http.StatusUnprocessableEntity, "invalid_input")
	case err != nil:
		return accounts.SessionFailure(r, operation, err)
	}
	return web.JSON(settings)
}
