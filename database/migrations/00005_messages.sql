-- +goose Up
CREATE TABLE messages (
    chat_id bigint NOT NULL REFERENCES chats(id),
    seq bigint NOT NULL CHECK (seq > 0),
    author_id bigint NOT NULL REFERENCES users(id),
    operation_id uuid NOT NULL,
    body text NOT NULL CHECK (body <> ''),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (chat_id, seq),
    UNIQUE (chat_id, author_id, operation_id)
);

-- +goose Down
DROP TABLE messages;
