package routes

import (
	"go.laravel.com/middleware"
	"go.laravel.com/routing"

	"github.com/2made1ra/kvak/handlers/messages"
)

func registerMessages(route *routing.Router) {
	route.Get("/chats/{id}", messages.Show)
	route.Get("/api/chats/{id}/messages", messages.History)
	// These handlers validate the contract's CSRF header after checking the session.
	route.Post("/api/chats/{id}/messages", messages.Send).Without(middleware.ValidateCSRFToken{})
	route.Post("/broadcasting/auth", messages.AuthorizeChannel).Without(middleware.ValidateCSRFToken{})
}
