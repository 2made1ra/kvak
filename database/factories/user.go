package factories

import (
	"go.laravel.com/factory"

	"github.com/2made1ra/kvak/models"
)

var User = factory.New(func(fake *factory.Faker) models.User {
	return models.User{
		Handle:      "@" + fake.UUID(),
		DisplayName: fake.Name(),
		Password:    fake.Password(),
		Visibility:  "self",
	}
})
