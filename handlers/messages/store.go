package messages

import (
	"context"
	"slices"
	"strconv"
	"time"

	"go.laravel.com/db"

	"github.com/2made1ra/kvak/handlers/profiles"
	"github.com/2made1ra/kvak/internal/chataccess"
	"github.com/2made1ra/kvak/jobs"
)

type message struct {
	ChatID      string          `json:"chat_id"`
	Seq         string          `json:"seq"`
	Author      profiles.Person `json:"author"`
	Body        string          `json:"body"`
	CreatedAt   string          `json:"created_at"`
	OperationID string          `json:"operation_id,omitempty"`
}

type savedMessage struct {
	Seq         int64
	AuthorID    int64
	Body        string
	CreatedAt   time.Time
	OperationID string
}

func (m savedMessage) forViewer(chatID, viewerID int64, author profiles.Person) message {
	result := message{
		ChatID:    strconv.FormatInt(chatID, 10),
		Seq:       strconv.FormatInt(m.Seq, 10),
		Author:    author,
		Body:      m.Body,
		CreatedAt: m.CreatedAt.UTC().Format(time.RFC3339Nano),
	}
	if m.AuthorID == viewerID {
		result.OperationID = m.OperationID
	}
	return result
}

const columns = "seq, author_id, body, created_at, operation_id::text AS operation_id"

func accessibleEnd(ctx context.Context, chatID, viewerID int64) (int64, error) {
	// A single placeholder binds the viewer even when the predicate uses it more than once.
	last, err := db.SelectOne[int64](ctx, `
		SELECT c.last_seq
		FROM chats c CROSS JOIN (SELECT ?::bigint AS id) viewer
		WHERE c.id = ? AND `+chataccess.CanAccess("c", "viewer.id"), viewerID, chatID)
	if db.IsNotFound(err) {
		return 0, errUnavailable
	}
	return last, err
}

type sendAttempt struct {
	operationID string
	stage       string
}

type sendResult struct {
	message  message
	replayed bool
}

func (a *sendAttempt) save(ctx context.Context, chatID, authorID int64, input sendInput) (sendResult, error) {
	a.stage = "lock_chat"
	_, err := db.SelectOne[int64](ctx, "SELECT id FROM chats WHERE id = ? FOR UPDATE", chatID)
	if db.IsNotFound(err) {
		return sendResult{}, errUnavailable
	}
	if err != nil {
		return sendResult{}, err
	}

	a.stage = "check_membership"
	if _, err := accessibleEnd(ctx, chatID, authorID); err != nil {
		return sendResult{}, err
	}

	a.stage = "find_operation"
	saved, err := db.SelectOne[savedMessage](ctx, "SELECT "+columns+
		" FROM messages WHERE chat_id = ? AND author_id = ? AND operation_id = ?::uuid",
		chatID, authorID, input.operationID,
	)
	replayed := err == nil
	switch {
	case db.IsNotFound(err):
		a.stage = "advance_chat"
		position, err := db.SelectOne[struct {
			LastSeq        int64
			LastActivityAt time.Time
		}](ctx, `
			UPDATE chats
			SET last_seq = last_seq + 1, last_activity_at = GREATEST(last_activity_at, clock_timestamp())
			WHERE id = ? RETURNING last_seq, last_activity_at
		`, chatID)
		if err != nil {
			return sendResult{}, err
		}

		a.stage = "insert_message"
		saved, err = db.SelectOne[savedMessage](ctx, `
			INSERT INTO messages (chat_id, seq, author_id, operation_id, body, created_at)
			VALUES (?, ?, ?, ?::uuid, ?, ?)
			RETURNING `+columns, chatID, position.LastSeq, authorID, input.operationID, input.body, position.LastActivityAt)
		if err != nil {
			return sendResult{}, err
		}

		a.stage = "enqueue_notification"
		if err := jobs.EnqueueMessage(ctx, chatID); err != nil {
			return sendResult{}, err
		}
	case err != nil:
		return sendResult{}, err
	case input.body != saved.Body:
		return sendResult{}, errConflict
	}

	a.stage = "read_author"
	author, err := profiles.PersonByID(ctx, authorID, authorID)
	if err != nil {
		return sendResult{}, err
	}
	return sendResult{message: saved.forViewer(chatID, authorID, author), replayed: replayed}, nil
}

func readPage(ctx context.Context, chatID, viewerID, last int64, cursor cursors) (map[string]any, error) {
	page := make(map[string]any)
	var records []savedMessage
	var err error
	switch {
	case cursor.after != nil:
		through := last
		if cursor.through != nil {
			through = *cursor.through
		}
		if through > last || *cursor.after > through {
			return nil, errInput
		}
		page["through"] = strconv.FormatInt(through, 10)
		records, err = db.Select[savedMessage](ctx, "SELECT "+columns+
			" FROM messages WHERE chat_id = ? AND seq > ? AND seq <= ? ORDER BY seq LIMIT ?",
			chatID, *cursor.after, through, cursor.limit)
	case cursor.before != nil:
		records, err = db.Select[savedMessage](ctx, "SELECT "+columns+
			" FROM messages WHERE chat_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?",
			chatID, *cursor.before, cursor.limit+1)
	default:
		page["through"] = strconv.FormatInt(last, 10)
		records, err = db.Select[savedMessage](ctx, "SELECT "+columns+
			" FROM messages WHERE chat_id = ? ORDER BY seq DESC LIMIT ?", chatID, cursor.limit+1)
	}
	if err != nil {
		return nil, err
	}
	if cursor.after == nil {
		page["next_before"] = nil
		if len(records) > cursor.limit {
			records = records[:cursor.limit]
			page["next_before"] = strconv.FormatInt(records[len(records)-1].Seq, 10)
		}
		slices.Reverse(records)
	}

	items := make([]message, 0, len(records))
	authors := make(map[int64]profiles.Person)
	for _, record := range records {
		author, found := authors[record.AuthorID]
		if !found {
			author, err = profiles.PersonByID(ctx, viewerID, record.AuthorID)
			if err != nil {
				return nil, err
			}
			authors[record.AuthorID] = author
		}
		items = append(items, record.forViewer(chatID, viewerID, author))
	}
	page["items"] = items
	return page, nil
}
