package models

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"

	"github.com/2made1ra/kvak/internal/chataccess"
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

var ErrHandleTaken = errors.New("handle is already registered")

// longPasswordHash marks a bcrypt hash of the password's SHA-256 digest.
// The marker keeps ordinary Laravel bcrypt hashes usable and prevents bcrypt
// from truncating passwords that exceed its input limit.
const longPasswordHash = "sha256+bcrypt:"

func CreateAccount(ctx context.Context, handle, password string) error {
	prefix := ""
	if len(password) > hash.MaxBytes {
		prefix = longPasswordHash
		password = passwordDigest(password)
	}
	hashed, err := hash.Make(ctx, password)
	if err != nil {
		return err
	}
	result, err := db.From(ctx).ExecContext(ctx, `
		INSERT INTO users (handle, password_hash) VALUES ($1, $2)
		ON CONFLICT (handle) DO NOTHING
	`, handle, prefix+hashed)
	if err != nil {
		return err
	}
	inserted, err := result.RowsAffected()
	if err == nil && inserted == 0 {
		return ErrHandleTaken
	}
	return err
}

func Authenticate(ctx context.Context, handle, password string) (*User, error) {
	provider := Users{ModelUsers: auth.ModelUsers[User]{Username: "handle"}}
	user, err := provider.FindForLogin(ctx, handle)
	if err != nil {
		return nil, err
	}
	hashed := ""
	if user != nil {
		hashed = user.Password
	}
	if bcryptHash, ok := strings.CutPrefix(hashed, longPasswordHash); ok {
		hashed = bcryptHash
		password = passwordDigest(password)
	} else if len(password) > hash.MaxBytes {
		hashed = ""
	}
	if !hash.From(ctx).CheckLogin(password, hashed) {
		return nil, nil
	}
	return user, nil
}

func passwordDigest(password string) string {
	sum := sha256.Sum256([]byte(password))
	return hex.EncodeToString(sum[:])
}

var ErrUserNotFound = errors.New("user does not exist")

type Person struct {
	Handle      string  `json:"handle"`
	DisplayName *string `json:"display_name,omitzero"`
	About       *string `json:"about,omitzero"`
}

func PersonByID(ctx context.Context, viewerID, userID int64) (Person, error) {
	return readPerson(ctx, viewerID, "u.id = $2", userID)
}

func PersonByHandle(ctx context.Context, viewerID int64, handle string) (Person, error) {
	return readPerson(ctx, viewerID, "u.handle = $2", handle)
}

func readPerson(ctx context.Context, viewerID int64, match string, target any) (Person, error) {
	var person Person
	err := db.From(ctx).QueryRowContext(ctx, `
		SELECT u.handle,
		       CASE WHEN access.show_fields THEN u.display_name END,
		       CASE WHEN access.show_fields THEN u.about END
		FROM users u
		CROSS JOIN LATERAL (
			SELECT u.id = $1 OR u.visibility = 'everyone' OR (
				$1 > 0 AND u.visibility = 'shared_groups' AND EXISTS (
					SELECT 1 FROM chats g
					WHERE `+chataccess.GroupMember("g", "$1")+" AND "+chataccess.GroupMember("g", "u.id")+`
				)
			) AS show_fields
		) access
		WHERE `+match, viewerID, target).Scan(&person.Handle, &person.DisplayName, &person.About)
	if errors.Is(err, sql.ErrNoRows) {
		return Person{}, ErrUserNotFound
	}
	return person, err
}

type Settings struct {
	Handle      string `json:"handle"`
	DisplayName string `json:"display_name"`
	About       string `json:"about"`
	Visibility  string `json:"visibility"`
}

func ReadSettings(ctx context.Context, userID int64) (Settings, error) {
	var settings Settings
	err := db.From(ctx).QueryRowContext(ctx, `
		SELECT handle, display_name, about, visibility FROM users WHERE id = $1
	`, userID).Scan(&settings.Handle, &settings.DisplayName, &settings.About, &settings.Visibility)
	return settings, err
}

func SaveSettings(ctx context.Context, userID int64, input Settings) (Settings, error) {
	var settings Settings
	err := db.From(ctx).QueryRowContext(ctx, `
		UPDATE users SET display_name = $2, about = $3, visibility = $4
		WHERE id = $1
		RETURNING handle, display_name, about, visibility
	`, userID, input.DisplayName, input.About, input.Visibility).
		Scan(&settings.Handle, &settings.DisplayName, &settings.About, &settings.Visibility)
	return settings, err
}
