package jobs

import (
	"context"
	"log/slog"
	"time"

	"go.laravel.com/broadcast"
	"go.laravel.com/config"
	"go.laravel.com/db"

	"github.com/2made1ra/kvak/internal/chataccess"
)

const (
	idleInterval = 250 * time.Millisecond
	errorWait    = 2 * time.Second
)

type pendingNotification struct {
	ID             int64
	ChatID         int64
	AffectedUserID *int64
}

// Work polls the durable outbox until the console context is canceled.
func Work(ctx context.Context) error {
	for ctx.Err() == nil {
		found, err := ProcessNext(ctx)
		if ctx.Err() != nil {
			break
		}

		delay := idleInterval
		switch {
		case err != nil:
			slog.WarnContext(ctx, "Не удалось обработать очередь уведомлений", "operation", "deliver_notification", "reason", "outbox_transaction")
			delay = errorWait
		case found:
			continue
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
		case <-timer.C:
		}
	}
	return nil
}

// ProcessNext reserves one committed job until the attempt ends. Concurrent
// workers skip reserved rows. A crash releases the lock and keeps the job.
func ProcessNext(ctx context.Context) (bool, error) {
	return db.TransactionValue(ctx, func(ctx context.Context) (bool, error) {
		job, err := db.SelectOne[pendingNotification](ctx, `
			SELECT id, chat_id, affected_user_id
			FROM notification_jobs
			WHERE (retry_state->>'next_at') IS NULL
			   OR (retry_state->>'next_at')::timestamptz <= clock_timestamp()
			ORDER BY (retry_state->>'next_at')::timestamptz NULLS FIRST, id
			LIMIT 1 FOR UPDATE SKIP LOCKED
		`)
		if db.IsNotFound(err) {
			return false, nil
		}
		if err != nil {
			return false, err
		}

		recipients, err := currentRecipients(ctx, job)
		if err != nil {
			return false, err
		}
		if err := deliver(ctx, recipients); err != nil {
			if ctx.Err() != nil {
				return false, ctx.Err()
			}
			slog.WarnContext(ctx, "Не удалось передать сигнал чата", "operation", "deliver_notification", "reason", "publication_failed", "job_id", job.ID)
			_, err := db.Exec(ctx, `
				UPDATE notification_jobs
				SET retry_state = jsonb_build_object('next_at', clock_timestamp() + ?::bigint * interval '1 millisecond')
				WHERE id = ?
			`, errorWait.Milliseconds(), job.ID)
			return true, err
		}
		_, err = db.Exec(ctx, "DELETE FROM notification_jobs WHERE id = ?", job.ID)
		return true, err
	})
}

func currentRecipients(ctx context.Context, job pendingNotification) ([]string, error) {
	lifetime := config.From(ctx).Session.Lifetime
	return db.Select[string](ctx, `
		SELECT s.channel_id::text
		FROM sessions s CROSS JOIN chats c
		WHERE c.id = ?
		  AND s.user_id IS NOT NULL
		  AND s.last_activity >= CURRENT_TIMESTAMP - (?::bigint * interval '1 second')
		  AND (s.user_id = ?::bigint OR `+chataccess.CanAccess("c", "s.user_id")+`)
		ORDER BY s.channel_id
	`, job.ChatID, int64(lifetime/time.Second), job.AffectedUserID)
}

func deliver(ctx context.Context, recipients []string) error {
	channels := make([]broadcast.Channel, 0, len(recipients))
	for _, id := range recipients {
		channels = append(channels, broadcast.Private("session."+id))
	}
	return broadcast.From(ctx).Event(ctx, changed{channels: channels})
}

type changed struct {
	channels []broadcast.Channel
}

func (e changed) BroadcastOn() []broadcast.Channel { return e.channels }
func (changed) BroadcastAs() string                { return "changed" }
func (changed) BroadcastNow() bool                 { return true }
func (changed) BroadcastWith() any                 { return struct{}{} }
