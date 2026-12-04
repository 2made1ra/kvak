package shell

import (
	"go.laravel.com/inertia"
	"go.laravel.com/web"
)

func Show(_ *web.Request) *web.Response {
	return inertia.Render("Shell", inertia.Props{})
}
