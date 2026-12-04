# Поручения авторам кода и тестов по контракту чатов

В TASK-10 привязали оба профиля к принятому контракту. Сервер на Go проверяет доступ, сохраняет данные в PostgreSQL и после фиксации передаёт через Reverb пустой сигнал. Вкладка React читает историю по HTTP и хранит состояние отправки до подтверждения. Автор тестов проверяет ответ API под каждой вымышленной сессией, а состояние строки в интерфейсе — во встроенном `@Browser`. [Автор кода](../../.codex/agents/code-writer.toml) · [Автор тестов](../../.codex/agents/test-writer.toml) · [Предыдущая настройка ролей](2026-12-03-finish-and-writers.md)

## Какие рекомендации Go вошли в профили

Автор кода передаёт контекст HTTP-запроса до обращения к БД, обрабатывает ожидаемые ошибки на границе HTTP и вводит интерфейс там, где он нужен вызывающему коду. Для отправки сообщения один объект транзакции обслуживает проверку прав, поиск ключа и запись. Выдать подтверждение можно после успешной фиксации. Если PostgreSQL вернула ошибку, наружу уходит предусмотренный контрактом отказ. [Рекомендации по ревью Go](https://go.dev/wiki/CodeReviewComments) · [Обработка ошибок](https://go.dev/blog/go1.13-errors) · [Транзакции](https://go.dev/doc/database/execute-transactions)

Автор тестов группирует независимые входы с одинаковой проверкой в именованные случаи `t.Run`. Потеря подтверждения — последовательность действий с одной историей, поэтому у неё один тест с наблюдением после каждого шага. При сбое по сообщению теста видно, чей запрос проверялся, какой результат получен и какой ожидался. За освобождение созданных тестом ресурсов отвечает `t.Cleanup`. [Рекомендации к Go-тестам](https://go.dev/wiki/TestComments) · [Именованные подтесты](https://go.dev/blog/subtests) · [Пакет testing](https://pkg.go.dev/testing)

Для проверки асинхронной доставки тест ждёт конкретное событие или состояние с предельным временем ожидания. В примере ниже такое наблюдение — первая запись в истории Яна до повтора Миры. Для конкурентного доступа к памяти Go подходит `go test -race` на затронутом пакете. Сохранность записи и уникальность ключа проверяются через независимые сессии на PostgreSQL. [Тестирование асинхронного кода](https://go.dev/blog/testing-time) · [Детектор гонок Go](https://go.dev/doc/articles/race_detector)

## Два поручения по одному сценарию

Ниже — проверочный пример для будущей карточки сообщений. Обе роли получают общий текст и своё поручение на английском. При выдаче работы координатор подставляет принятую исходную ревизию с каркасом, пути двух отдельных worktree и подтверждённые имена файлов. Пример предполагает, что схема сообщений, сессии, чтение истории и обработчик уведомлений уже доступны. [Архитектура](../architecture.md) · [Потерянное подтверждение в TASK-4](../client-server-contract.md#s5) · [Спецификация сообщений](../../openspec/changes/define-first-version/specs/chat-messages/spec.md)

**Общая часть**

> Use the lost-acknowledgement case in `docs/client-server-contract.md#s5`, the wire rules under `#wire` and the operations under `#messages`. Mira and Yan have separate sessions in an empty direct chat. Mira sends “Да” to `POST /api/chats/11/messages`. The first write commits at seq "1", but its response is lost. Yan reads one message. Even if history arrives first, Mira sees one failed row with “Повторить”. Retrying the same UUID and body returns 200 for the original message and timestamp. Both histories still contain one row. Reusing that UUID for “Нет” returns 409 operation_conflict. A fresh send of “Да” with a new UUID returns 201 at seq "2". Each participant now sees two rows. Only Mira receives her operation_id.

**Поручение автору кода**

> In your code worktree, own `routes/api.go`, `handlers/messages/send.go`, `handlers/messages/history.go` and `resources/js/pages/Chat.tsx`. Pass the request context into the send transaction. Under the chat lock, check membership and look up the key. For a fresh key, write the message, position and notification job in that transaction, then check that commit succeeded before replying. A replay of the same body returns the saved confirmation. Map a conflicting body to 409 operation_conflict. Preserve the key in the pending row and reconcile it with history. Format changed Go files with gofmt and run go vet and go test on the affected packages, the TypeScript check and the client build. Report the files and observed results.

**Поручение автору тестов**

> In your test worktree on the common base, own `tests/feature/message_retry_test.go` and `tests/feature/testdata/message_retry.json`. Use two fictional sessions and a dedicated PostgreSQL 18.7 database. Get the chat ID from setup. Keep the sequence in one TestMessageRetry. Discard the first POST response on the sender side. Before retrying, read Yan's history through GET and require exactly one row at seq "1". Stop this test if that prerequisite fails. Record the original timestamp, compare it with the retry confirmation, then check the conflict and the fresh send. On a mismatch identify the reader, step, got and want. Run `go test -count=1 -v ./tests/feature -run '^TestMessageRetry$'` and report the first unmet expectation on the base. Check the failed row, “Повторить” and the final rows in the built-in @Browser with a response dropped after commit. If the preview or fault simulation is unavailable, report that observation as pending.

## Что сверено до реализации

В исходной ревизии `квак` для TASK-10 (`8e02cc3`) отсутствуют манифесты приложения. Каталоги маршрутов, обработчиков и страниц, `tests/feature/`, тестовый клиент `tests/tests.go` и фабрики `database/factories/` сверены с тегом шаблона `v0.1.1` (`37f2331`). Имена файлов сообщений в примере относятся к будущей реализации. Команды `npm run types:check` и `npm run build` объявлены в манифесте шаблона. Для интеграционного прогона потребуется отдельная PostgreSQL 18.7. Настройки очереди, сессий и вещания проверяются в тестовом окружении перед проверкой доставки. [Шаблон на проверенной ревизии](https://github.com/laravel/go/tree/37f23314e35af2cbd8ee928cb2bb922aaa2207ce) · [Принятый стек](../stack.md)

На 4 декабря 2026 года профили и пример подготовлены в рабочем дереве `feature/writer-profiles`. Результаты проверок указаны в карточке. Коммит записи можно найти через `git log --diff-filter=A -- docs/journal/2026-12-04-writer-profiles.md`. [TASK-10](<../../backlog/tasks/task-10 - Адаптировать-авторов-кода-и-тестов-под-архитектуру-«квак».md>)
