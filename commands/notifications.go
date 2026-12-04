package commands

import (
	"context"

	"go.laravel.com/console"

	"github.com/2made1ra/kvak/jobs"
)

type notificationWork struct{}

func (notificationWork) Name() string { return "notifications:work" }
func (notificationWork) Description() string {
	return "Обрабатывать уведомления чатов"
}
func (notificationWork) LongRunning() bool { return true }

func (notificationWork) Run(ctx context.Context, c *console.Console) error {
	c.Infof("Обработка уведомлений чатов. Для остановки нажмите Ctrl+C.")
	return jobs.Work(ctx)
}
