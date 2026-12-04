package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
	"github.com/2made1ra/kvak/handlers/shell"
)

func Web(route *routing.Router, _ *config.Config) {
	route.Get("/", func(r *web.Request) *web.Response {
		if _, err := accounts.Current(r.Context(), r); err == nil {
			return web.Redirect("/chats")
		}
		return shell.Show(r)
	})
	registerAccounts(route)
	registerDirect(route)
	registerGroups(route)
	registerMessages(route)
}
