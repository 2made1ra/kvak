package bootstrap

import (
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/postgres"
	"go.laravel.com/inertia"
	"go.laravel.com/middleware"

	"github.com/2made1ra/kvak/commands"
	"github.com/2made1ra/kvak/database/seeders"
	"github.com/2made1ra/kvak/handlers/accounts"
	"github.com/2made1ra/kvak/jobs"
	"github.com/2made1ra/kvak/models"
	"github.com/2made1ra/kvak/resources"
	"github.com/2made1ra/kvak/routes"
)

func Options() laravel.Options {
	return laravel.Options{
		Routes: laravel.Routes{
			Web:    routes.Web,
			Health: "/up",
		},
		Middleware: func(m *laravel.Middleware, _ *config.Config) {
			m.Web.Remove(middleware.ValidateCSRFToken{})
			m.Web.Prepend(accounts.ResponsePolicy{})
			m.Web.Append(auth.Session[models.User]{Username: "handle"}, inertia.Middleware{ErrorPage: "Error", Share: accounts.SharedProps})
		},
		Views:   resources.Views,
		Drivers: []db.Driver{postgres.Driver},
		Users: []laravel.UserProvider{laravel.Users[models.User](models.Users{
			ModelUsers: auth.ModelUsers[models.User]{Username: "handle"},
		})},
		Commands: commands.All,
		Seeders:  seeders.All,
		Jobs:     jobs.All,
	}
}
