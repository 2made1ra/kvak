package jobs

import (
	"context"
	"errors"

	"go.laravel.com/db"
)

// EnqueueMessage must run in the same transaction as the message insert.
func EnqueueMessage(ctx context.Context, chatID int64) error {
	if !db.InTransaction(ctx) {
		return errors.New("notification enqueue requires a transaction")
	}
	_, err := db.Exec(ctx, "INSERT INTO notification_jobs (chat_id, kind) VALUES (?, 'message')", chatID)
	return err
}
