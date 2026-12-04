package messages

import (
	"errors"
	"net/url"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
)

var errInput = errors.New("invalid message input")

// decimal decodes the canonical decimal form used by IDs and cursors.
func decimal(value string, minimum int64) (int64, error) {
	number, err := strconv.ParseInt(value, 10, 64)
	if err != nil || number < minimum || strconv.FormatInt(number, 10) != value {
		return 0, errInput
	}
	return number, nil
}

type sendInput struct {
	operationID string
	body        string
}

func readSend(r *web.Request) (sendInput, error) {
	fields, ok := accounts.ReadStrings(r, "operation_id", "body")
	if !ok {
		return sendInput{}, errInput
	}
	key := fields["operation_id"]
	id, err := uuid.Parse(key)
	if err != nil || !strings.EqualFold(id.String(), key) {
		return sendInput{}, errInput
	}
	body := fields["body"]
	if body == "" || strings.ContainsRune(body, 0) {
		return sendInput{}, errInput
	}
	return sendInput{operationID: id.String(), body: body}, nil
}

type cursors struct {
	limit   int
	before  *int64
	after   *int64
	through *int64
}

func readCursors(query string) (cursors, error) {
	params, err := url.ParseQuery(query)
	if err != nil {
		return cursors{}, errInput
	}
	result := cursors{limit: 50}
	for name, values := range params {
		if len(values) != 1 {
			return cursors{}, errInput
		}
		if name == "limit" {
			limit, err := strconv.ParseUint(values[0], 10, 8)
			if err != nil || limit < 1 || limit > 50 {
				return cursors{}, errInput
			}
			result.limit = int(limit)
			continue
		}
		var destination **int64
		var minimum int64
		switch name {
		case "before":
			destination = &result.before
			minimum = 1
		case "after":
			destination = &result.after
		case "through":
			destination = &result.through
		default:
			return cursors{}, errInput
		}
		value, err := decimal(values[0], minimum)
		if err != nil {
			return cursors{}, err
		}
		*destination = &value
	}
	if result.after == nil {
		if result.through != nil {
			return cursors{}, errInput
		}
	} else if result.before != nil || (result.through != nil && *result.after > *result.through) {
		return cursors{}, errInput
	}
	return result, nil
}
