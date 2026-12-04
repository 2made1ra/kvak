---
id: TASK-15
title: Реализовать учётные записи и профили
status: Готово
assignee:
  - Руководитель TASK-15
created_date: '2026-12-04T07:27:23Z'
updated_date: '2026-12-04T08:03:39Z'
labels: []
milestone: m-3
dependencies:
  - TASK-14
references:
  - docs/client-server-contract.md
  - docs/mockups-task-13-review.md
  - openspec/changes/define-first-version/specs/user-accounts/spec.md
  - openspec/changes/define-first-version/specs/profile-visibility/spec.md
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Пункты 2.2 и 2.6. Бэк владеет handlers/accounts/, handlers/profiles/, серверной сессией, точным поиском и общей выборкой Person для текущего читателя. Фронт владеет resources/js/pages/{Auth,Search,Profile,Settings}/ и состоянием сессии. Тесты пары — tests/feature/accounts* и profiles*, клиентские тесты рядом со своими экранами. Пути планируемые.

Старт от каркаса. Для общих групп достаточно строк из тестовых данных. Передать другим парам получение текущей сессии и Person в их снимке БД. Совместную сверку полей собеседника, автора и превью выполнить на сборке с чатами.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Свободный точный ник регистрируется, занятый и недопустимый получают отказы по контракту. Разный допустимый регистр различается, поиск по части ника не находит человека, гостю поиск закрыт.
- [x] #2 Вход по верному паролю создаёт сессию, ошибочный пароль отклоняется. После выхода открытая вкладка очищается и старая сессия теряет доступ.
- [x] #3 Владелец меняет свои поля и видимость, чужие настройки недоступны. Для владельца, гостя и собеседника проверить self, everyone → self и shared_groups при двух, одной и нуле общих групп. На странице, в поиске и чатах сервер отдаёт только разрешённые ключи Person.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
4 декабря 2026. Рабочий чат TASK-15 на GPT-6.2 Astra High ведёт feature/task-15 от f97a1ca. Владелец согласовал двух code-writer (фронтенд и бэкенд) и независимого test-writer, все на GPT-6.2 Sol Medium. Следующий шаг — реализация по критериям карточки в отдельных worktree с минимальными адресными проверками и одним общим прогоном после интеграции.

Три исполнителя начали с f97a1ca. Для TASK-16–18 серверный handlers/accounts экспортирует Reader{UserID int64, Handle, ChannelName string}, Current(ctx context.Context,r *web.Request)(Reader,error), ErrUnauthenticated, CheckCSRF(r *web.Request) bool, ReadSnapshot[T any](ctx context.Context, read func(context.Context)(T,error))(T,error). В транзакции передавайте её ctx в Current и handlers/profiles.PersonByID(ctx,viewerID,userID int64) или PersonByHandle(ctx,viewerID int64,handle string), обе функции возвращают (profiles.Person,error). viewerID=0 для гостя. ErrUserNotFound означает отсутствующего пользователя. Person содержит Handle string, DisplayName/About *string. В защищённых командах сначала проверяется сессия, затем CSRF. На клиенте resources/js/account/session.ts экспортирует Session{handle,channel_name,csrf_token}, Person, useSession()/getSessionSnapshot() → {session,status,generation}, subscribeSession(listener), refreshSession(), invalidateSession(). В resources/js/account/api.ts доступны apiRequest<T>(fullPath,{method?,body?,csrfToken?,access?:'session'|'public',signal?}), ApiError{status,code}, StaleSessionError. По умолчанию запрос защищён. AppShell принимает requiresSession. После входа открывается /chats.

Сессии, видимость, экраны и два HTTP-теста перенесены в общую рабочую копию. TestAccountsHTTP и TestProfilesVisibilityHTTP прошли на отдельном PostgreSQL 18.7. На общей сборке проверить выход из открытой вкладки и применение правил Person в чатах.

Готово в общей рабочей копии. Проверены три критерия по TestAccountsHTTP и TestProfilesVisibilityHTTP, одна сессия в двух вкладках, поиск и открытие существующего диалога. Отчёт — docs/journal/2026-12-04-first-version-integration.md.
<!-- SECTION:NOTES:END -->
