---
id: TASK-7
title: Закрепить команду завершения этапа в develop
status: Готово
assignee:
  - '@orchestrator'
created_date: '2026-12-03T16:47:36Z'
updated_date: '2026-12-03T16:48:41Z'
labels: []
milestone: m-0
dependencies: []
references:
  - https://github.com/2made1ra/kvak/pull/2
  - CONTRIBUTING.md#завершение-этапа
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Фраза «заканчиваем этап» поручает главному чату проверить результат, сохранить коммиты и передать их через PR в develop. Выпуск в main остаётся за владельцем.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Правило доступно из AGENTS.md и описывает коммиты, проверки и фактическое слияние в develop.
- [x] #2 В Gitflow зафиксированы личная проверка владельца и его PR из релизной ветки в main.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Владелец принял одного исполнителя — главный чат в текущем профиле.

Проверены ссылки из AGENTS.md, README, процесса и журнала. Слияние этапа направлено в develop. Выпуск проводит владелец через релизный PR.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Правило завершения этапа закреплено в AGENTS.md и Gitflow. Готовый результат входит в PR № 2.
<!-- SECTION:FINAL_SUMMARY:END -->
