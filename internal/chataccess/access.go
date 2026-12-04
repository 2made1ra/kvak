// Package chataccess defines the chat membership predicates used by PostgreSQL reads and writes.
package chataccess

import "fmt"

// GroupMember matches group ownership or current membership. chatAlias and actorSQL
// must be trusted SQL fragments, for example "c" and "$2" or "u.id".
func GroupMember(chatAlias, actorSQL string) string {
	return fmt.Sprintf(`(%[1]s.kind = 'group' AND (
		%[1]s.owner_id = %[2]s OR EXISTS (
			SELECT 1 FROM group_members AS chataccess_member
			WHERE chataccess_member.group_id = %[1]s.id
			  AND chataccess_member.user_id = %[2]s
		)
	))`, chatAlias, actorSQL)
}

// CanAccess matches either a direct participant or a current group member.
// Its arguments follow the same rules as GroupMember. When using it after
// locking a chat row, check membership in a separate SQL statement so the
// check observes changes committed by the preceding lock holder.
func CanAccess(chatAlias, actorSQL string) string {
	direct := fmt.Sprintf("(%[1]s.kind = 'direct' AND %[2]s IN (%[1]s.user_low, %[1]s.user_high))", chatAlias, actorSQL)
	return "(" + direct + " OR " + GroupMember(chatAlias, actorSQL) + ")"
}
