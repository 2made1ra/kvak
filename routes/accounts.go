package routes

import (
	"go.laravel.com/inertia"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/accounts"
	"github.com/2made1ra/kvak/handlers/profiles"
)

func registerAccounts(route *routing.Router) {
	route.Get("/login", accountPage("Auth/Login"))
	route.Get("/register", accountPage("Auth/Register"))
	route.Get("/search", accountPage("Search/Index"))
	route.Get("/people/{handle}", func(r *web.Request) *web.Response {
		return inertia.Render("Profile/Show", inertia.Props{"handle": r.PathValue("handle")})
	})
	route.Get("/settings", accountPage("Settings/Index"))

	route.Post("/api/accounts", accounts.Register)
	route.Post("/api/session", accounts.Login)
	route.Get("/api/session", accounts.ShowSession)
	route.Delete("/api/session", accounts.Logout)
	route.Get("/api/users", profiles.Search)
	route.Get("/api/profiles/{handle}", profiles.Show)
	route.Get("/api/profiles/{handle}/settings", profiles.ShowSettings)
	route.Put("/api/profiles/{handle}/settings", profiles.UpdateSettings)
}

func accountPage(component string) web.Handler {
	return func(*web.Request) *web.Response {
		return inertia.Render(component, inertia.Props{})
	}
}
