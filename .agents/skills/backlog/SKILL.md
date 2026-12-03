---
name: backlog
description: Покажи очередь «квак», порекомендуй карточку на «что дальше?» или обнови доску по результату, блокеру и проверкам. Полным выполнением карточки управляет addition.
---

Read the shared queue from any linked worktree with `./scripts/backlog`. Only the coordinator in the primary checkout changes cards. Before writing, check the branch for the feature or section. Follow the [project workflow](../../../docs/workflows/project.md#очередь-задач) for dependencies and delivery.

For «что дальше?» use read-only commands. Check `git status --short --branch`, `./scripts/openspec list --json`, and `./scripts/backlog task list --json` for assigned work or pending review. To find new work, query `./scripts/backlog task list --milestone "<stage>" --status "В очереди" --ready --json` and inspect the candidate with `./scripts/backlog task view <ID> --plain`. Report the ID and the reason, or the outstanding prerequisite.

For a card that requires writing application code, also check the accepted architecture, mockups and [implementation plan](../../../docs/workflows/project.md#план-параллельной-реализации). The CLI's `--ready` filter covers recorded card dependencies. When planning parallel work, identify which cards can start together, their separate areas of change and the order in which their branches can be integrated. The coordinator records the agreed assignments in the primary checkout.

For a request to take or resume a card, follow [addition](../addition/SKILL.md). For a direct board update, change only the requested card and fields. Use `task create "<outcome>" --milestone "<stage>"` for agreed work and `--depends-on` for blocking task IDs. Use `task edit <ID> --add-ref <link>` for an artifact or PR, and `--append-notes` for a decision or the next step.
