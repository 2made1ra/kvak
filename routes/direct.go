package routes

import (
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"github.com/2made1ra/kvak/handlers/chatlist"
	"github.com/2made1ra/kvak/handlers/direct"
)

func registerDirect(route *routing.Router) {
	route.Get("/chats", chatlist.Show)
	api := route.Prefix("/api").JSON()
	api.Get("/chats", chatlist.Index)
	api.Post("/direct-chats", direct.Open).Middleware(web.MiddlewareFunc(func(r *web.Request, next web.Next) *web.Response {
		// Leave the body unread so the handler can check the session and CSRF before decoding it.
		matched := r.Route()
		matched.Standard = true
		r.SetRoute(matched)
		return next(r)
	}))
}
