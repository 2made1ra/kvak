package seeders

import (
	"context"
	"errors"
	"fmt"

	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/hash"
)

const (
	DemoPassword          = "Туман у реки 17"
	DemoDirectID    int64 = 900000000000000011
	DemoGroupID     int64 = 900000000000000021
	demoMiraID      int64 = 900000000000000001
	demoYanID       int64 = 900000000000000002
	demoLevID       int64 = 900000000000000003
	demoOtherMiraID int64 = 900000000000000004
)

var All = []laravel.Seeder{{Name: "demo", Run: Demo}}

func Demo(ctx context.Context) error {
	env := config.From(ctx).App.Env
	if env != config.Local && env != config.Testing {
		return errors.New("демо-набор доступен в окружениях local и testing")
	}

	return db.Transaction(ctx, func(ctx context.Context) error {
		conn := db.From(ctx)
		if _, err := conn.ExecContext(ctx, "LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE"); err != nil {
			return fmt.Errorf("подготовить загрузку демо-набора: %w", err)
		}
		var populated, seeded bool
		err := conn.QueryRowContext(ctx, `
			SELECT EXISTS (SELECT 1 FROM users),
			       EXISTS (SELECT 1 FROM users WHERE id = $1 AND handle = '@mira')
		`, demoMiraID).Scan(&populated, &seeded)
		if err != nil {
			return fmt.Errorf("проверить состояние демо-набора: %w", err)
		}
		if seeded {
			return nil
		}
		if populated {
			return errors.New("для первой загрузки демо-набора нужна пустая таблица users")
		}

		passwordHash, err := hash.Make(ctx, DemoPassword)
		if err != nil {
			return fmt.Errorf("хешировать пароль демо-набора: %w", err)
		}

		if _, err := conn.ExecContext(ctx, `
			INSERT INTO users (id, handle, password_hash, display_name, about, visibility) VALUES
			($1, '@mira', $5, 'Мира', 'Учусь на первом курсе', 'everyone'),
			($2, '@yan', $5, 'Ян', '', 'self'),
			($3, '@yAn', $5, 'Лев', '', 'self'),
			($4, '@miRa', $5, 'Другая Мира', '', 'self')
		`, demoMiraID, demoYanID, demoLevID, demoOtherMiraID, passwordHash); err != nil {
			return fmt.Errorf("добавить демо-пользователей: %w", err)
		}

		if _, err := conn.ExecContext(ctx, `
			INSERT INTO chats (id, kind, user_low, user_high, owner_id, last_seq, last_activity_at) VALUES
			($1, 'direct', $3, $4, NULL, 1, '2026-12-04T09:00:00Z'),
			($2, 'group', NULL, NULL, $3, 1, '2026-12-04T09:01:00Z')
		`, DemoDirectID, DemoGroupID, demoMiraID, demoYanID); err != nil {
			return fmt.Errorf("добавить демо-чаты: %w", err)
		}
		if _, err := conn.ExecContext(ctx, `
			INSERT INTO group_members (group_id, user_id) VALUES ($1, $2), ($1, $3)
		`, DemoGroupID, demoYanID, demoLevID); err != nil {
			return fmt.Errorf("добавить состав демо-группы: %w", err)
		}
		if _, err := conn.ExecContext(ctx, `
			INSERT INTO messages (chat_id, seq, author_id, operation_id, body, created_at) VALUES
			($1, 1, $3, '31161ee4-3f25-4775-a1a8-000000000001', 'Встретимся?', '2026-12-04T09:00:00Z'),
			($2, 1, $3, '31161ee4-3f25-4775-a1a8-000000000002', 'Привет, группа!', '2026-12-04T09:01:00Z')
		`, DemoDirectID, DemoGroupID, demoMiraID); err != nil {
			return fmt.Errorf("добавить сообщения демо-набора: %w", err)
		}

		return nil
	})
}
