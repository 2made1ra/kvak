package chatlist

import (
	"context"
	"strconv"
	"time"

	"github.com/2made1ra/kvak/handlers/profiles"
)

type chatRow struct {
	ChatID      string           `json:"chat_id"`
	Kind        string           `json:"kind"`
	Peer        *profiles.Person `json:"peer,omitempty"`
	OwnerHandle string           `json:"owner_handle,omitempty"`
	LastMessage *messagePreview  `json:"last_message"`
}

type messagePreview struct {
	Seq       string          `json:"seq"`
	Author    profiles.Person `json:"author"`
	Body      string          `json:"body"`
	CreatedAt string          `json:"created_at"`
}

func listRows(ctx context.Context, viewerID int64) ([]chatRow, error) {
	records, err := readRecords(ctx, viewerID)
	if err != nil {
		return nil, err
	}

	people := make(map[int64]*profiles.Person)
	personByID := func(userID int64) (*profiles.Person, error) {
		if person, ok := people[userID]; ok {
			return person, nil
		}
		person, err := profiles.PersonByID(ctx, viewerID, userID)
		if err != nil {
			return nil, err
		}
		people[userID] = &person
		return &person, nil
	}

	items := make([]chatRow, 0, len(records))
	for _, record := range records {
		item := chatRow{
			ChatID:      strconv.FormatInt(record.id, 10),
			Kind:        record.kind,
			OwnerHandle: record.owner.String,
		}
		if record.peerID.Valid {
			item.Peer, err = personByID(record.peerID.Int64)
			if err != nil {
				return nil, err
			}
		}
		if record.seq.Valid {
			author, err := personByID(record.authorID.Int64)
			if err != nil {
				return nil, err
			}
			item.LastMessage = &messagePreview{
				Seq:       strconv.FormatInt(record.seq.Int64, 10),
				Author:    *author,
				Body:      record.body.String,
				CreatedAt: record.createdAt.Time.UTC().Format(time.RFC3339Nano),
			}
		}
		items = append(items, item)
	}
	return items, nil
}
