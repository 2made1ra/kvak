package accounts

import (
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"

	"go.laravel.com/web"
)

var handlePattern = regexp.MustCompile(`^@[a-z0-9][A-Za-z0-9_-]*$`)

func ValidHandle(handle string) bool {
	return handlePattern.MatchString(handle)
}

// ReadStrings accepts a JSON object with exactly the requested string fields.
func ReadStrings(r *web.Request, fields ...string) (map[string]string, bool) {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" || r.URL.RawQuery != "" || r.Body == nil {
		return nil, false
	}
	var body map[string]*string
	if err := json.UnmarshalRead(r.Body, &body); err != nil || len(body) != len(fields) {
		return nil, false
	}
	input := make(map[string]string, len(fields))
	for _, key := range fields {
		value := body[key]
		if value == nil {
			return nil, false
		}
		input[key] = *value
	}
	return input, true
}

func SearchHandle(r *web.Request) (string, bool) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	handles := query["handle"]
	if err != nil || len(query) != 1 || len(handles) != 1 || !ValidHandle(handles[0]) {
		return "", false
	}
	return handles[0], true
}

func noCommandBody(r *web.Request) bool {
	if r.URL.RawQuery != "" {
		return false
	}
	if r.Body == nil || r.Body == http.NoBody {
		return true
	}
	var first [1]byte
	_, err := io.ReadFull(r.Body, first[:])
	return errors.Is(err, io.EOF)
}

func Error(status int, code string) *web.Response {
	return web.JSON(map[string]map[string]string{"error": {"code": code}}).WithStatus(status)
}

func SessionFailure(r *web.Request, operation string, err error) *web.Response {
	if errors.Is(err, ErrUnauthenticated) {
		return Error(http.StatusUnauthorized, "unauthenticated")
	}
	return TemporaryFailure(r, operation, err)
}

func TemporaryFailure(r *web.Request, operation string, err error) *web.Response {
	// Database errors can include input values. Report the operation and error type.
	r.Report(fmt.Errorf("%s failed (%T)", operation, err))
	return Error(http.StatusServiceUnavailable, "temporarily_unavailable")
}
