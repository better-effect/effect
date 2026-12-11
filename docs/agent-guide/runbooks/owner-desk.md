# Runbook: Owner desk

The owner desk turns the owner's choices into GitHub state. It prepares owner questions, records answers and files decision issues. It never decides, never edits Drive, and never answers a question the owner did not answer.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

## Trigger

The owner's decision partner (his Claude chat) starts a session and relays the owner's words, with the decision id (`Q<n>`, `DL-<n>`).

## Pick and claim

Take only the issues the relayed answer names. They carry `wait:owner`. No claim ref: the owner's relay is the lock.

## Steps

1. **Prepare** (when asked): for each `wait:owner` issue, check that its newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE` comment follows the template in `docs/process.md`, section "Owner questions", with options ranked by AI legibility and an `AI:` line per option (DL-235). A question without them goes back to its author before it reaches the owner. Prepare them in DL-254 order (`priority:hotfix` → `priority:P0` → `P3`, then `Depends on`, then age). Send the owner's partner one line per item: link, question, options, recommendation, what it blocks.
2. **Find the record first.** Search for a `kind:decision` issue for this decision id (open or closed). Reuse it. Never file a second one.
3. **An open `kind:decision` issue the answer settles** (row I05): Post an `ANSWER` comment on it. Give it its enforcement (step 5). Remove `wait:owner`. Close it. Comment the `ANSWER` link on each issue whose `Depends on` names it.
4. **A work issue whose question the answer settles** (row I04): first the decision record. Reuse the one step 2 found, or file `Owner decision Q<n> (DL-<n>): <topic>` with `kind:decision`, the owner's words with date and time, and one row per point decided. On either path, run step 5 (for an existing record, check its enforcement link and add it if it is missing). If the record found is an open `kind:decision` issue that this answer also settles, run step 3 on it first (its `ANSWER`, `wait:owner` removed, closed, dependents told). If the answer does not settle it, leave it open. After step 5, close a record that you filed here. Only then, on the work issue, post `ANSWER (owner, <date>): <decision> (DL-<n>, #<decision issue>)`. Then remove `wait:owner`. Then make the stage move that the answer names (`stage:merge` goes to `stage:code-review`).
5. **Enforcement** (rows I04 and I05, before you close the decision issue and before you unblock the work). Create or reuse the enforcing issue: a lint or CI issue under #872 where a tool can check the decision, otherwise a process issue for the next process PR. Link it from the decision issue (`docs/process.md`, "Owner questions", DL-219). A naming decision also gets its row in `tools/scripts/vocabulary.json`: file the row issue in the same pass as the decision issue ([owner decision DL-306](https://github.com/better-effect/effect/issues/2024)).
6. **Follow-ups.** Work the answer promises becomes its own issue (section "Follow-up work" of `docs/process.md`).
7. **Owner merge** (row P07) and Drive edits are the owner's own. The desk never does them.
8. **Audit `SETTLED` comments** ([owner decision DL-461](https://github.com/better-effect/effect/issues/2888)). Check each `SETTLED` comment that the supervisor lists in #731 against the rule it names. A wrong one gets a correction comment and a follow-up issue (`docs/process.md`, "Owner questions").

## Done

Each relayed answer has its `ANSWER` comment and exactly one decision record that links its enforcing issue. The record is closed when the answer settles it or the desk filed it from the answer. An existing open record that the answer does not settle stays open with its `wait:owner`. No `wait:owner` is left on the issues the answer settles.

## Handoff

Report the links to the owner's partner. The supervisor rebuilds #730 on its next pass.
