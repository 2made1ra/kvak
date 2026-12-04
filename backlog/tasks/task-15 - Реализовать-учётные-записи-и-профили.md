---
id: TASK-15
title: Реализовать учётные записи и профили
status: В очереди
assignee: []
created_date: '2026-12-04T07:27:23Z'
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
- [ ] #1 Свободный точный ник регистрируется, занятый и недопустимый получают отказы по контракту. Разный допустимый регистр различается, поиск по части ника не находит человека, гостю поиск закрыт.
- [ ] #2 Вход по верному паролю создаёт сессию, ошибочный пароль отклоняется. После выхода открытая вкладка очищается и старая сессия теряет доступ.
- [ ] #3 Владелец меняет свои поля и видимость, чужие настройки недоступны. Для владельца, гостя и собеседника проверить self, everyone → self и shared_groups при двух, одной и нуле общих групп. На странице, в поиске и чатах сервер отдаёт только разрешённые ключи Person.
<!-- AC:END -->
