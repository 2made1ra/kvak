package chatlist

import (
	"context"
	"errors"
	"net/http"

	"go.laravel.com/inertia"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
)

var errInvalidInput = errors.New("список чатов не принимает параметры")

func Show(_ *web.Request) *web.Response {
	return inertia.Render("ChatList/Index", inertia.Props{}).WithHeader("Cache-Control", "private, no-store")
}

func Index(r *web.Request) *web.Response {
	items, err := accounts.ReadSnapshot(r.Context(), func(ctx context.Context) ([]chatRow, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return nil, err
		}
		if r.URL.RawQuery != "" {
			return nil, errInvalidInput
		}
		return listRows(ctx, reader.UserID)
	})
	var response *web.Response
	switch {
	case err == nil:
		response = web.JSON(struct {
			Items []chatRow `json:"items"`
		}{Items: items})
	case errors.Is(err, errInvalidInput):
		response = accounts.Error(http.StatusUnprocessableEntity, "invalid_input")
	default:
		response = accounts.SessionFailure(r, "прочитать список чатов", err)
	}
	return response.WithHeader("Cache-Control", "private, no-store")
}
