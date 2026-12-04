-- +goose Up
CREATE TABLE sessions (
    id varchar(255) PRIMARY KEY,
    user_id bigint REFERENCES users(id) ON DELETE CASCADE,
    channel_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ip_address varchar(45),
    user_agent text,
    payload text NOT NULL,
    last_activity timestamptz NOT NULL
);
CREATE INDEX sessions_last_activity_idx ON sessions (last_activity);
CREATE INDEX sessions_user_activity_idx ON sessions (user_id, last_activity) WHERE user_id IS NOT NULL;

-- +goose Down
DROP TABLE sessions;
