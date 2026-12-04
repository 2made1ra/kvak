package main

import (
	laravel "go.laravel.com"

	"github.com/2made1ra/kvak/bootstrap"
)

func main() {
	laravel.Run(bootstrap.Options())
}
