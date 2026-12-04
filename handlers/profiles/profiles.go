package profiles

import (
	"context"
	"errors"
	"net/http"

	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
	"github.com/2made1ra/kvak/models"
)

var ErrUserNotFound = models.ErrUserNotFound

type Person = models.Person

// PersonByID reads visible profile fields through the caller's database view.
// Pass zero for an unauthenticated viewer.
func PersonByID(ctx context.Context, viewerID, userID int64) (Person, error) {
	return models.PersonByID(ctx, viewerID, userID)
}

// PersonByHandle reads visible profile fields for an exact handle.
func PersonByHandle(ctx context.Context, viewerID int64, handle string) (Person, error) {
	return models.PersonByHandle(ctx, viewerID, handle)
}

var errInvalidInput = errors.New("invalid profile input")

func Search(r *web.Request) *web.Response {
	items, err := accounts.ReadSnapshot(r.Context(), func(ctx context.Context) ([]Person, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return nil, err
		}
		handle, ok := accounts.SearchHandle(r)
		if !ok {
			return nil, errInvalidInput
		}
		person, err := PersonByHandle(ctx, reader.UserID, handle)
		if errors.Is(err, ErrUserNotFound) {
			return []Person{}, nil
		}
		if err != nil {
			return nil, err
		}
		return []Person{person}, nil
	})
	switch {
	case errors.Is(err, errInvalidInput):
		return accounts.Error(http.StatusUnprocessableEntity, "invalid_input")
	case err != nil:
		return accounts.SessionFailure(r, "search by handle", err)
	}
	return web.JSON(struct {
		Items []Person `json:"items"`
	}{Items: items})
}

func Show(r *web.Request) *web.Response {
	handle := r.PathValue("handle")
	if !accounts.ValidHandle(handle) || r.URL.RawQuery != "" {
		return accounts.Error(http.StatusUnprocessableEntity, "invalid_input")
	}
	person, err := accounts.ReadSnapshot(r.Context(), func(ctx context.Context) (Person, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil && !errors.Is(err, accounts.ErrUnauthenticated) {
			return Person{}, err
		}
		return PersonByHandle(ctx, reader.UserID, handle)
	})
	switch {
	case errors.Is(err, ErrUserNotFound):
		return accounts.Error(http.StatusNotFound, "user_not_found")
	case err != nil:
		return accounts.TemporaryFailure(r, "read profile", err)
	}
	return web.JSON(person)
}
