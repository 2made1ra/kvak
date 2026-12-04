-- +goose Up
CREATE TABLE group_members (
    group_id bigint NOT NULL,
    kind text NOT NULL DEFAULT 'group' CHECK (kind = 'group'),
    user_id bigint NOT NULL REFERENCES users(id),
    PRIMARY KEY (group_id, user_id),
    FOREIGN KEY (group_id, kind) REFERENCES chats(id, kind) ON DELETE CASCADE
);
CREATE INDEX group_members_user_group_idx ON group_members (user_id, group_id);

-- +goose Down
DROP TABLE group_members;
