package routes

import (
	"go.laravel.com/routing"

	"github.com/2made1ra/kvak/handlers/groups"
)

func registerGroups(route *routing.Router) {
	route.Get("/groups/new", groups.CreatePage)
	route.Get("/groups/{id}/members", groups.MembersPage)

	api := route.Prefix("/api").JSON()
	api.Post("/groups", groups.Create)
	api.Get("/groups/{id}/members", groups.Members)
	api.Put("/groups/{id}/members/{handle}", groups.AddMember)
	api.Delete("/groups/{id}/members/{handle}", groups.RemoveMember)
}
