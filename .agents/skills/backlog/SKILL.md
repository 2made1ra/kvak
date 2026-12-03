---
name: backlog
description: Inspect the Kvak board, recommend the next card, take one assigned task, or report a blocker or result. Use for «что дальше?», «бери следующую» and board updates.
---

Read the shared queue from any linked worktree with `./scripts/backlog`. Only the coordinator in the primary checkout changes cards. Before claiming one, switch that checkout to the feature or section branch that owns the work. Initialization is closed. Keep board writes off main and develop. One branch and PR can deliver several related cards. Follow the [project workflow](../../../docs/workflows/project.md#очередь-задач) for dependencies and completion.

For «что дальше?» use read-only commands. Check `git status --short --branch`, `./scripts/openspec list --json`, and `./scripts/backlog task list --json` for existing work and review. For a new assignment, use `./scripts/backlog task list --milestone "<stage>" --status "В очереди" --ready --json` for the authorized stage. Inspect the candidate with `./scripts/backlog task view <ID> --plain`. Check its owner and any outstanding decision recorded in the description or notes. Explain the next card and why it comes first in Russian. If blocked, identify the specific prerequisite.

For «бери следующую» or a direct assignment, the main chat rereads status, owner, dependencies and stage, then follows the [team approval rule](../../../AGENTS.md#согласование-команды). Keep the card queued until the owner accepts the roster. Record it in the card when assigning the task with `./scripts/backlog task edit <ID> --assignee <@owner> --status "В работе" --plain`. Pass its ID to the worker. When creating a card for agreed work, use `task create "<outcome>" --milestone "<stage>"` and record any blocking task IDs with `--depends-on`. Append OpenSpec or PR references with `--add-ref`. Close after verification and wait for a new assignment before taking another card.
