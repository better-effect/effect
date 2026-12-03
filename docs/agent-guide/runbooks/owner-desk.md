# Runbook: Owner desk

The owner desk turns the owner's choices into GitHub state. It prepares owner questions, records answers and files decision issues. It never decides, never edits Drive, and never answers a question the owner did not answer.

## Trigger

The owner's decision partner (his Claude chat) starts a session and relays the owner's words, with the decision id (`Q<n>`, `DL-<n>`).

## Pick and claim

Take only the issues the relayed answer names. They carry `wait:owner`. No claim ref: the owner's relay is the lock.

## Steps

1. **Prepare** (when asked): for each `wait:owner` issue, check that its newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE` comment follows the template in `docs/process.md`, section "Owner questions". Send the owner's partner one line per item: link, question, options, recommendation, what it blocks.
2. **Record a decision** (rows I04, I05):
   - File the decision issue `Owner decision Q<n> (DL-<n>): <topic>` with `kind:decision`, the owner's words with date and time, and one row per point decided. Close it.
   - On each work issue the answer covers: comment `ANSWER (owner, <date>): <decision> (DL-<n>, #<decision issue>)`, remove `wait:owner`, and make the stage move the answer names.
   - An open `kind:decision` issue the answer settles: `ANSWER` comment, close it, comment on each issue whose `Depends on` names it.
3. **Follow-ups.** Work the answer promises becomes its own issue (section "Follow-up work" of `docs/process.md`).
4. **Owner merge** (row P07) and Drive edits are the owner's own; the desk never does them.

## Done

Each relayed answer has its `ANSWER` comment, its closed decision issue, and no `wait:owner` left on the issues it settles.

## Handoff

Report the links to the owner's partner. The supervisor rebuilds #730 on its next pass.
