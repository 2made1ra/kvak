package direct

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"go.laravel.com/db"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
)

var (
	errCSRFFailed   = errors.New("токен CSRF не подтверждён")
	errInvalidInput = errors.New("некорректный ник собеседника")
)

func Open(r *web.Request) *web.Response {
	chatID, err := db.TransactionValue(r.Context(), func(ctx context.Context) (int64, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return 0, err
		}
		if !accounts.CheckCSRF(r) {
			return 0, errCSRFFailed
		}
		input, ok := accounts.ReadStrings(r, "handle")
		if !ok || !accounts.ValidHandle(input["handle"]) {
			return 0, errInvalidInput
		}
		return openPair(ctx, reader.UserID, input["handle"])
	})
	var response *web.Response
	switch {
	case err == nil:
		response = web.JSON(struct {
			ChatID string `json:"chat_id"`
		}{ChatID: strconv.FormatInt(chatID, 10)})
	case errors.Is(err, errCSRFFailed):
		response = accounts.Error(http.StatusForbidden, "csrf_failed")
	case errors.Is(err, errInvalidInput), errors.Is(err, errSelfDialog):
		response = accounts.Error(http.StatusUnprocessableEntity, "invalid_input")
	case errors.Is(err, errUserNotFound):
		response = accounts.Error(http.StatusNotFound, "user_not_found")
	default:
		response = accounts.SessionFailure(r, "открыть личный диалог", err)
	}
	return response.WithHeader("Cache-Control", "private, no-store")
}
