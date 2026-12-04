package groups

import (
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net/http"
	"strconv"

	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
)

var (
	errInvalidInput = errors.New("invalid group input")
	errCSRF         = errors.New("invalid CSRF token")
)

func CreatePage(_ *web.Request) *web.Response {
	return private(inertia.Render("Groups/Create"))
}

func MembersPage(r *web.Request) *web.Response {
	chatID := r.PathValue("id")
	if _, ok := parseChatID(chatID); !ok {
		return private(web.Fail(&web.Error{Status: http.StatusNotFound}))
	}
	return private(inertia.Render("Groups/Members", inertia.Props{"chat_id": chatID}))
}

func Create(r *web.Request) *web.Response {
	chatID, err := db.TransactionValue(r.Context(), func(ctx context.Context) (int64, error) {
		reader, err := commandReader(ctx, r)
		if err != nil {
			return 0, err
		}

		mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || mediaType != "application/json" || r.URL.RawQuery != "" {
			return 0, errInvalidInput
		}
		body, err := r.JSON[map[string]json.RawMessage]()
		if err != nil || body == nil || len(body) != 0 {
			return 0, errInvalidInput
		}
		return createGroup(ctx, reader.UserID)
	})
	if err != nil {
		return failure(r, err)
	}
	return private(web.Created(map[string]string{"chat_id": strconv.FormatInt(chatID, 10)}))
}

func Members(r *web.Request) *web.Response {
	ctx := r.Context()
	list, err := accounts.ReadSnapshot(ctx, func(ctx context.Context) (memberList, error) {
		reader, err := accounts.Current(ctx, r)
		if err != nil {
			return memberList{}, err
		}

		chatID, ok := parseChatID(r.PathValue("id"))
		if !ok || r.URL.RawQuery != "" {
			return memberList{}, errInvalidInput
		}
		return listMembers(ctx, chatID, reader.UserID)
	})
	if err != nil {
		return failure(r, err)
	}
	return private(web.JSON(list))
}

func AddMember(r *web.Request) *web.Response {
	return editMembers(r, true)
}

func RemoveMember(r *web.Request) *web.Response {
	return editMembers(r, false)
}

func editMembers(r *web.Request, add bool) *web.Response {
	err := db.Transaction(r.Context(), func(ctx context.Context) error {
		reader, err := commandReader(ctx, r)
		if err != nil {
			return err
		}

		chatID, ok := parseChatID(r.PathValue("id"))
		handle := r.PathValue("handle")
		if !ok || !accounts.ValidHandle(handle) || r.URL.RawQuery != "" {
			return errInvalidInput
		}
		body, err := r.PeekBody(1)
		if err != nil || len(body) != 0 {
			return errInvalidInput
		}
		return changeMembership(ctx, chatID, reader.UserID, handle, add)
	})
	if err != nil {
		return failure(r, err)
	}
	return private(web.NoContent())
}

func commandReader(ctx context.Context, r *web.Request) (accounts.Reader, error) {
	reader, err := accounts.Current(ctx, r)
	if err != nil {
		return accounts.Reader{}, err
	}
	if !accounts.CheckCSRF(r) {
		return accounts.Reader{}, errCSRF
	}
	return reader, nil
}

func parseChatID(id string) (int64, bool) {
	n, err := strconv.ParseInt(id, 10, 64)
	return n, err == nil && n > 0 && strconv.FormatInt(n, 10) == id
}

func failure(r *web.Request, err error) *web.Response {
	var status int
	var code string
	switch {
	case errors.Is(err, accounts.ErrUnauthenticated):
		status, code = http.StatusUnauthorized, "unauthenticated"
	case errors.Is(err, errCSRF):
		status, code = http.StatusForbidden, "csrf_failed"
	case errors.Is(err, errInvalidInput):
		status, code = http.StatusUnprocessableEntity, "invalid_input"
	case errors.Is(err, errChatUnavailable):
		status, code = http.StatusNotFound, "chat_unavailable"
	case errors.Is(err, errNotOwner):
		status, code = http.StatusForbidden, "not_owner"
	case errors.Is(err, errUserNotFound):
		status, code = http.StatusNotFound, "user_not_found"
	case errors.Is(err, errOwnerMembershipRequired):
		status, code = http.StatusConflict, "owner_membership_required"
	default:
		return private(accounts.TemporaryFailure(r, r.Method+" group operation", err))
	}

	return private(accounts.Error(status, code))
}

func private(response *web.Response) *web.Response {
	return response.WithHeader("Cache-Control", "private, no-store")
}
