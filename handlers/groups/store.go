package groups

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"go.laravel.com/db"

	"github.com/2made1ra/kvak/internal/chataccess"
)

var (
	errChatUnavailable         = errors.New("group unavailable")
	errNotOwner                = errors.New("group owner required")
	errUserNotFound            = errors.New("user not found")
	errOwnerMembershipRequired = errors.New("group owner must remain a member")
)

type memberList struct {
	OwnerHandle   string   `json:"owner_handle"`
	MemberHandles []string `json:"member_handles"`
}

func createGroup(ctx context.Context, actorID int64) (int64, error) {
	groupID, err := db.SelectOne[int64](ctx, "INSERT INTO chats (kind, owner_id) VALUES ('group', $1) RETURNING id", actorID)
	if err != nil {
		return 0, fmt.Errorf("insert group: %w", err)
	}

	return groupID, enqueueMembershipChange(ctx, groupID, actorID)
}

func listMembers(ctx context.Context, groupID, actorID int64) (memberList, error) {
	type member struct {
		OwnerHandle  string
		MemberHandle string
	}

	rows, err := db.Select[member](ctx, `
		SELECT owner.handle AS owner_handle, member.handle AS member_handle
		FROM chats AS c
		JOIN users AS owner ON owner.id = c.owner_id
		JOIN LATERAL (
			SELECT c.owner_id AS user_id
			UNION
			SELECT gm.user_id FROM group_members AS gm WHERE gm.group_id = c.id
		) AS participants ON true
		JOIN users AS member ON member.id = participants.user_id
		WHERE c.id = $1 AND `+chataccess.GroupMember("c", "$2")+`
		ORDER BY member.handle`, groupID, actorID)
	if err != nil {
		return memberList{}, fmt.Errorf("list group members: %w", err)
	}
	if len(rows) == 0 {
		return memberList{}, errChatUnavailable
	}

	result := memberList{OwnerHandle: rows[0].OwnerHandle, MemberHandles: make([]string, 0, len(rows))}
	for _, row := range rows {
		result.MemberHandles = append(result.MemberHandles, row.MemberHandle)
	}
	return result, nil
}

func changeMembership(ctx context.Context, groupID, actorID int64, handle string, add bool) error {
	ownerID, err := db.SelectOne[int64](ctx, "SELECT owner_id FROM chats WHERE id = $1 AND kind = 'group' FOR UPDATE", groupID)
	if errors.Is(err, sql.ErrNoRows) {
		return errChatUnavailable
	}
	if err != nil {
		return fmt.Errorf("lock group: %w", err)
	}
	if actorID != ownerID {
		// The first statement may have waited for another membership change to commit.
		member, err := db.SelectOne[bool](ctx, "SELECT "+chataccess.GroupMember("c", "$2")+" FROM chats AS c WHERE c.id = $1", groupID, actorID)
		if err != nil {
			return fmt.Errorf("check membership: %w", err)
		}
		if member {
			return errNotOwner
		}
		return errChatUnavailable
	}

	targetID, err := db.SelectOne[int64](ctx, "SELECT id FROM users WHERE handle = $1", handle)
	if errors.Is(err, sql.ErrNoRows) {
		return errUserNotFound
	}
	if err != nil {
		return fmt.Errorf("find group member by handle: %w", err)
	}
	if targetID == ownerID {
		if add {
			return nil
		}
		return errOwnerMembershipRequired
	}

	statement := "DELETE FROM group_members WHERE group_id = $1 AND user_id = $2"
	if add {
		statement = "INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT (group_id, user_id) DO NOTHING"
	}

	result, err := db.Exec(ctx, statement, groupID, targetID)
	if err != nil {
		return fmt.Errorf("change group membership: %w", err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("count changes to group membership: %w", err)
	}
	if changed == 0 {
		return nil
	}

	return enqueueMembershipChange(ctx, groupID, targetID)
}

func enqueueMembershipChange(ctx context.Context, groupID, targetID int64) error {
	_, err := db.Exec(ctx, "INSERT INTO notification_jobs (chat_id, kind, affected_user_id) VALUES ($1, 'membership', $2)", groupID, targetID)
	if err != nil {
		return fmt.Errorf("enqueue group membership notification: %w", err)
	}
	return nil
}
