package messages

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"go.laravel.com/broadcast"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
)

var (
	errCSRF        = errors.New("csrf failed")
	errUnavailable = errors.New("chat unavailable")
	errConflict    = errors.New("operation conflict")
	errChannel     = errors.New("channel forbidden")
)

func Show(r *web.Request) *web.Response {
	return inertia.Render("Chat/Show", inertia.Props{"chat_id": r.PathValue("id")}).
		WithHeader("Cache-Control", "private, no-store")
}

func History(r *web.Request) *web.Response {
	page, err := accounts.ReadSnapshot(r, func(ctx context.Context) (map[string]any, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return nil, err
		}
		chatID, err := decimal(r.PathValue("id"), 1)
		if err != nil {
			return nil, err
		}
		last, err := accessibleEnd(ctx, chatID, reader.UserID)
		if err != nil {
			return nil, err
		}
		cursor, err := readCursors(r.URL.RawQuery)
		if err != nil {
			return nil, err
		}
		return readPage(ctx, chatID, reader.UserID, last, cursor)
	})
	if err != nil {
		status, code := outcome(err)
		return reject(status, code)
	}
	return reply(http.StatusOK, page)
}

func Send(r *web.Request) *web.Response {
	attempt := sendAttempt{stage: "begin_transaction"}
	result, err := db.TransactionValue(r, func(ctx context.Context) (sendResult, error) {
		attempt.stage = "check_session"
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return sendResult{}, err
		}
		if !accounts.CheckCSRF(r) {
			return sendResult{}, errCSRF
		}
		chatID, err := decimal(r.PathValue("id"), 1)
		if err != nil {
			return sendResult{}, err
		}
		input, err := readSend(r)
		if err != nil {
			return sendResult{}, err
		}
		attempt.operationID = input.operationID

		result, err := attempt.save(ctx, chatID, reader.UserID, input)
		if err == nil {
			attempt.stage = "commit_transaction"
		}
		return result, err
	})
	if err != nil {
		status, code := outcome(err)
		if status == http.StatusServiceUnavailable {
			// The database error itself can contain the row's text.
			details := "operation=send_message reason=" + attempt.stage
			if attempt.operationID != "" {
				details += " operation_id=" + attempt.operationID
			}
			if queryErr, ok := errors.AsType[*db.QueryError](err); ok && queryErr.Code != "" {
				details += " sqlstate=" + queryErr.Code
			}
			r.Report(fmt.Errorf("Не удалось отправить сообщение (%s)", details))
		}
		return reject(status, code)
	}

	status := http.StatusCreated
	if result.replayed {
		status = http.StatusOK
	}
	return reply(status, map[string]message{"message": result.message})
}

func AuthorizeChannel(r *web.Request) *web.Response {
	grant, err := accounts.ReadSnapshot(r, func(ctx context.Context) (broadcast.Grant, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return broadcast.Grant{}, err
		}
		if !accounts.CheckCSRF(r) {
			return broadcast.Grant{}, errCSRF
		}
		fields, ok := accounts.ReadStrings(r, "socket_id", "channel_name")
		if !ok {
			return broadcast.Grant{}, errInput
		}
		socket := fields["socket_id"]
		if broadcast.ValidateSocket(socket) != nil {
			return broadcast.Grant{}, errInput
		}
		if fields["channel_name"] != reader.ChannelName {
			return broadcast.Grant{}, errChannel
		}
		channel := broadcast.Private(strings.TrimPrefix(reader.ChannelName, "private-"))
		return broadcast.From(ctx).Authorize(socket, channel, nil)
	})
	if err != nil {
		status, code := outcome(err)
		return reject(status, code)
	}
	return reply(http.StatusOK, grant)
}

func outcome(err error) (int, string) {
	switch {
	case errors.Is(err, accounts.ErrUnauthenticated):
		return http.StatusUnauthorized, "unauthenticated"
	case errors.Is(err, errCSRF):
		return http.StatusForbidden, "csrf_failed"
	case errors.Is(err, errChannel):
		return http.StatusForbidden, "channel_forbidden"
	case errors.Is(err, errInput):
		return http.StatusUnprocessableEntity, "invalid_input"
	case errors.Is(err, errUnavailable):
		return http.StatusNotFound, "chat_unavailable"
	case errors.Is(err, errConflict):
		return http.StatusConflict, "operation_conflict"
	default:
		return http.StatusServiceUnavailable, "temporarily_unavailable"
	}
}

func reply(status int, value any) *web.Response {
	return web.JSON(value).
		WithStatus(status).
		WithHeader("Cache-Control", "private, no-store")
}

func reject(status int, code string) *web.Response {
	return reply(status, map[string]map[string]string{"error": {"code": code}})
}
