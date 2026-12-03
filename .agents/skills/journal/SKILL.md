---
name: journal
description: Record an applied Kvak change and its rationale in the indexed project journal. Use at feature finish, after a meaningful setup change, or when asked to record or locate a past change.
---

# Project change journal

For a lookup, start at `docs/journal/README.md`. Check the linked files, PR or Git history to distinguish a working-tree change from one that shipped. Report the reason and the exact revision when known.

For a new entry:

1. Group one applied change across all involved chats. Include setup, fixes and reversals. Check for an existing entry for the same work. A discussion or a proposed feature alone belongs in its usual planning artifacts.
2. Write a concise Russian note in `docs/journal/YYYY-MM-DD-topic.md`. Start with a meaningful H1 for the index. Record what changed, why, the evidence, and links to affected files, the OpenSpec change or the PR. Mention a rejected alternative or a rollback dependency when either helps explain the choice.
3. Put the note in the same change as the implementation. For already committed work, verify the revision before citing it. For uncommitted work, state its status as of the entry date and provide a file-history lookup. A correction or reversal of a recorded decision gets a dated note linking to its predecessor.
4. From the repo root run `node scripts/journal-index.mjs` and `node scripts/journal-index.mjs --check`. After integrating parallel changes, regenerate the one shared index from the combined notes. The journal operation ends with the note and index; committing, merging or reverting depends on the user's request and project Git rules.
