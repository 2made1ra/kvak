package feature_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
)

func TestProfilesVisibilityHTTP(t *testing.T) {
	app, pool := accountApp(t)
	owner, peer, guest := newAccountClient(app), newAccountClient(app), newAccountClient(app)
	const handle = "@mira"
	const peerHandle = "@yan"
	const password = "Туман у реки 17"
	const peerPassword = "Свет над рекой 29"
	path := "/api/profiles/" + url.PathEscape(handle)
	settings := path + "/settings"

	guest.expectError(t, http.MethodGet, path, "", http.StatusNotFound, "user_not_found")
	owner.loadGuestToken(t)
	owner.register(t, handle, password)
	owner.login(t, handle, password)
	peer.loadGuestToken(t)
	peer.register(t, peerHandle, peerPassword)
	peer.login(t, peerHandle, peerPassword)

	profileSettings := func(name, about, visibility string) map[string]any {
		return map[string]any{"handle": handle, "display_name": name, "about": about, "visibility": visibility}
	}
	owner.expectJSON(t, http.MethodGet, settings, "", http.StatusOK, profileSettings("", "", "self"))
	owner.expectJSON(t, http.MethodGet, path, "", http.StatusOK, map[string]any{"handle": handle, "display_name": "", "about": ""})

	execSQL(t, pool, `
		INSERT INTO chats (id, kind, owner_id)
		SELECT ids.id, 'group', users.id FROM (VALUES (21), (22)) AS ids(id)
		CROSS JOIN users WHERE handle = '@mira';
		INSERT INTO group_members (group_id, user_id)
		SELECT chats.id, users.id FROM chats CROSS JOIN users
		WHERE chats.id IN (21, 22) AND handle = '@yan';
	`)

	const name, about = "Мира", "Учусь на первом курсе"
	nickOnly := map[string]any{"handle": handle}
	fullPerson := map[string]any{"handle": handle, "display_name": name, "about": about}

	checkReaders := func(phase string, peerProfile, guestProfile map[string]any) {
		t.Helper()
		if !t.Run(phase, func(t *testing.T) {
			guest.expectJSON(t, http.MethodGet, path, "", http.StatusOK, guestProfile)
			for _, reader := range []struct {
				name   string
				client *accountClient
				want   map[string]any
			}{
				{"owner", owner, fullPerson},
				{"peer", peer, peerProfile},
			} {
				t.Run(reader.name, func(t *testing.T) {
					reader.client.expectJSON(t, http.MethodGet, path, "", http.StatusOK, reader.want)
					reader.client.expectJSON(t, http.MethodGet, searchPath(handle), "", http.StatusOK, map[string]any{"items": []any{reader.want}})
				})
			}
		}) {
			t.FailNow()
		}
	}
	setVisibility := func(visibility string) {
		t.Helper()
		owner.expectJSON(t, http.MethodPut, settings, settingsBody(name, about, visibility), http.StatusOK, profileSettings(name, about, visibility))
		owner.expectJSON(t, http.MethodGet, settings, "", http.StatusOK, profileSettings(name, about, visibility))
	}

	setVisibility("self")
	checkReaders("self with two shared groups", nickOnly, nickOnly)

	for _, tc := range []struct {
		name string
		body string
	}{
		{"missing about", `{"display_name":"Мира","visibility":"self"}`},
		{"null about", `{"display_name":"Мира","about":null,"visibility":"self"}`},
		{"unknown visibility", settingsBody(name, about, "public")},
	} {
		t.Run("settings reject "+tc.name, func(t *testing.T) {
			owner.expectError(t, http.MethodPut, settings, tc.body, http.StatusUnprocessableEntity, "invalid_input")
		})
	}
	owner.expectJSON(t, http.MethodGet, settings, "", http.StatusOK, profileSettings(name, about, "self"))
	owner.expectJSON(t, http.MethodPut, settings, settingsBody(name, "", "self"), http.StatusOK, profileSettings(name, "", "self"))
	owner.expectJSON(t, http.MethodGet, settings, "", http.StatusOK, profileSettings(name, "", "self"))

	setVisibility("everyone")
	checkReaders("everyone", fullPerson, fullPerson)
	guest.expectError(t, http.MethodGet, settings, "", http.StatusUnauthorized, "unauthenticated")
	peer.expectError(t, http.MethodGet, settings, "", http.StatusForbidden, "not_owner")
	peer.expectError(t, http.MethodPut, settings, settingsBody("Ян", "Попытка изменить профиль Миры", "self"), http.StatusForbidden, "not_owner")
	peer.expectError(t, http.MethodGet, "/api/profiles/%40mi/settings", "", http.StatusForbidden, "not_owner")
	owner.expectJSON(t, http.MethodGet, settings, "", http.StatusOK, profileSettings(name, about, "everyone"))

	setVisibility("self")
	checkReaders("everyone to self", nickOnly, nickOnly)

	setVisibility("shared_groups")
	checkReaders("two shared groups", fullPerson, nickOnly)
	execSQL(t, pool, "DELETE FROM group_members WHERE group_id = 21")
	checkReaders("one shared group", fullPerson, nickOnly)
	execSQL(t, pool, "DELETE FROM group_members WHERE group_id = 22")
	checkReaders("zero shared groups", nickOnly, nickOnly)
}

func settingsBody(name, about, visibility string) string {
	body, _ := json.Marshal(map[string]string{"display_name": name, "about": about, "visibility": visibility})
	return string(body)
}
