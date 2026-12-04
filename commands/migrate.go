package commands

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/console"
	"go.laravel.com/db"

	"github.com/2made1ra/kvak/database/migrations"
)

var All = []laravel.Command{migrateUp{}, migrateDown{}, notificationWork{}}

type migrateUp struct{}

func (migrateUp) Name() string        { return "db:up" }
func (migrateUp) Description() string { return "Применить миграции PostgreSQL" }

func (migrateUp) Run(ctx context.Context, c *console.Console) error {
	provider, err := migrations.New(db.From(ctx).Pool())
	if err != nil {
		return err
	}
	applied, err := provider.Up(ctx)
	if err != nil {
		return err
	}
	c.Infof("Применено миграций: %d", len(applied))

	return nil
}

type migrateDown struct{}

func (migrateDown) Name() string { return "db:down" }
func (migrateDown) Description() string {
	return "Откатить последнюю миграцию PostgreSQL"
}

func (migrateDown) Run(ctx context.Context, c *console.Console) error {
	provider, err := migrations.New(db.From(ctx).Pool())
	if err != nil {
		return err
	}
	result, err := provider.Down(ctx)
	if err != nil {
		return err
	}
	c.Infof("Отменена миграция: %s", result.Source.Path)

	return nil
}
