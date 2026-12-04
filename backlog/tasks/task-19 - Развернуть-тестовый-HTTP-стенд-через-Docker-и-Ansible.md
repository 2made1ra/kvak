---
id: TASK-19
title: Развернуть тестовый HTTP-стенд через Docker и Ansible
status: Готово
assignee:
  - Главный чат
created_date: '2026-12-04T08:12:56Z'
updated_date: '2026-12-04T08:24:03Z'
labels: []
milestone: m-3
dependencies:
  - TASK-18
type: chore
ordinal: 16000
---

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Один образ запускает HTTP-приложение, Reverb и worker; клиент по внешнему HTTP отправляет сообщения и получает обновления.
- [x] #2 Ansible готовит Ubuntu/Debian по SSH, применяет миграции и сохраняет данные и секреты при повторной выкладке.
- [x] #3 Команда make deploy VPS=user@host разворачивает текущую рабочую копию; в репозитории есть короткая инструкция.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
4 декабря 2026 согласованы три code-writer GPT-6.2 Sol High: контейнер, Ansible и Make. Главный чат сводит изменения в feature/first-version-implementation. Готовим репозиторий для будущего VPS, проверяем на локальном стенде.

Вторичный запуск сценария выкладки вернул KVAK_DEPLOY_CURRENT, идентификаторы контейнеров и файл секретов сохранились. Во встроенном браузере на обычном HTTP по IP проверены регистрация, отправка и получение через WebSocket. Make и Ansible проверены локально. Первое SSH-подключение, установка пакетов на чистом VPS и внешний IP ожидают адрес владельца. Отчёт — docs/journal/2026-12-04-http-vps-deploy.md.

На чистом образе Ubuntu 24.04 LTS Ansible действительно установил восемь системных пакетов. docker.service теперь явно запускается и включается при загрузке независимо от исходного состояния. Проверка systemd и SSH на VPS остаётся частью первой выкладки.
<!-- SECTION:NOTES:END -->
