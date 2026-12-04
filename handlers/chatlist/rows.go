package chatlist

import (
	"context"
	"database/sql"
	"fmt"

	"go.laravel.com/db"

	"github.com/2made1ra/kvak/internal/chataccess"
)

type chatRecord struct {
	id        int64
	kind      string
	peerID    sql.NullInt64
	owner     sql.NullString
	seq       sql.NullInt64
	authorID  sql.NullInt64
	body      sql.NullString
	createdAt sql.NullTime
}

func readRecords(ctx context.Context, viewerID int64) ([]chatRecord, error) {
	records := make([]chatRecord, 0)
	rows, err := db.From(ctx).QueryContext(ctx, `
		SELECT c.id, c.kind, CASE WHEN c.user_low = $1 THEN c.user_high ELSE c.user_low END,
		       owner.handle, latest.seq, latest.author_id, latest.body, latest.created_at
		FROM chats AS c
		LEFT JOIN users AS owner ON owner.id = c.owner_id
		LEFT JOIN messages AS latest ON latest.chat_id = c.id AND latest.seq = c.last_seq
		WHERE `+chataccess.CanAccess("c", "$1")+`
		ORDER BY latest.created_at DESC NULLS LAST, c.id ASC
	`, viewerID)
	if err != nil {
		return nil, fmt.Errorf("прочитать список чатов: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var record chatRecord
		if err := rows.Scan(&record.id, &record.kind, &record.peerID, &record.owner,
			&record.seq, &record.authorID, &record.body, &record.createdAt); err != nil {
			return nil, fmt.Errorf("прочитать строку списка чатов: %w", err)
		}
		records = append(records, record)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("прочитать список чатов: %w", err)
	}
	return records, nil
}
