package direct

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"go.laravel.com/db"
)

var (
	errUserNotFound = errors.New("собеседник не найден")
	errSelfDialog   = errors.New("личный диалог с собой")
)

func openPair(ctx context.Context, viewerID int64, handle string) (int64, error) {
	conn := db.From(ctx)
	var peerID int64
	err := conn.QueryRowContext(ctx, `SELECT id FROM users WHERE handle = $1`, handle).Scan(&peerID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, errUserNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("найти собеседника: %w", err)
	}
	if viewerID == peerID {
		return 0, errSelfDialog
	}

	low, high := min(viewerID, peerID), max(viewerID, peerID)
	var chatID int64
	err = conn.QueryRowContext(ctx, `
		INSERT INTO chats (kind, user_low, user_high)
		SELECT 'direct', $1::bigint, $2::bigint
		WHERE NOT EXISTS (
			SELECT 1 FROM chats WHERE kind = 'direct' AND user_low = $1 AND user_high = $2
		)
		ON CONFLICT (user_low, user_high) WHERE kind = 'direct' DO NOTHING
		RETURNING id
	`, low, high).Scan(&chatID)
	if errors.Is(err, sql.ErrNoRows) {
		// A fresh READ COMMITTED statement can see the winning concurrent insert.
		err = conn.QueryRowContext(ctx, `
			SELECT id FROM chats WHERE kind = 'direct' AND user_low = $1 AND user_high = $2
		`, low, high).Scan(&chatID)
	}
	if err != nil {
		return 0, fmt.Errorf("открыть личный диалог: %w", err)
	}
	return chatID, nil
}
