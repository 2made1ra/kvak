package models

import (
	"context"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/model"
)

type User struct {
	ID            int64   `json:"id"`
	Handle        string  `json:"handle"`
	DisplayName   string  `json:"display_name"`
	About         string  `json:"about"`
	Visibility    string  `json:"visibility"`
	Password      string  `db:"password_hash" json:"-"`
	RememberToken *string `json:"-"`
}

type Users struct {
	auth.ModelUsers[User]
}

// UpdatePassword also supports the session guard's automatic bcrypt rehash.
func (Users) UpdatePassword(ctx context.Context, user *User, hash string) error {
	return model.Update(ctx, user, db.Values{"password_hash": hash})
}
