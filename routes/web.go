package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"github.com/2made1ra/kvak/handlers/shell"
)

func Web(route *routing.Router, _ *config.Config) {
	route.Get("/", shell.Show)
	registerAccounts(route)
	registerDirect(route)
	registerGroups(route)
	registerMessages(route)
}
