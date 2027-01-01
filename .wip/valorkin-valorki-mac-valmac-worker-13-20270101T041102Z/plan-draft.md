**Scope:** `ai-sdlc/common-knowledge/review/merge-ready.md`. The first text of this issue named `docs/agent-guide/runbooks/red-review.md` and `docs/process.md`. Both files are gone: the process text moved to `ai-sdlc/`.

## What happened

On 8 Dec 2026, `code-review-3` set `review/verdict` to `success` on #2457 after a RED review (round 2). That PR head is also the head that goes to code review, because GREEN changes no file. The PR had a `VERDICT: APPROVED` and a `success` status with no code review. The supervisor set the status to `pending`. `code-review-4` also set the status on the same head in RED round 1 (`failure`).

## Cause

Row P04 gives `review/verdict` to the code verdict. The RED review runbook does not say that it sets no status. Merge-ready check 2 asks for `VERDICT: APPROVED` for the head, and does not say which stage.

## Acceptance criteria

1. The RED review runbook says that a RED review sets no `review/verdict` status.
2. Merge-ready check 2 asks for a `stage=code-review` verdict for the head.
3. A decision with no check gets a check (DL-219): the queue verdict check of #1972 refuses a head whose newest approval has `stage=red-review`, or this issue links the follow-up that does it.

Related: #1716.

The change waits for the one open process PR (row P11).

## State on main

Base: acae63cbb23ce4fe6dad8e74bccfbda2ac1e1380

| Criterion | State | Evidence on `origin/main` |
|---|---|---|
| 1 | met | `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`: "Do not set the commit status `review/verdict`. Only the code reviewer sets it." |
| 2 | open | Condition 2 of `ai-sdlc/common-knowledge/review/merge-ready.md` asks for "a `VERDICT: APPROVED` for this head" and names no stage. |
| 3 | met by another check, see below | `checkQueue` in `ze-factory/domain/effects/src/effect-check.ts` and the case `[RCK-14]` |

Criterion 3 in detail:

- The runner refuses the effect `queue-pr` unless the newest approval with `stage=code-review` names the PR head. The case `[RCK-14]` of `ze-factory/domain/effects/test/review2-effect-checks.spec.ts` holds a red-review approval on the head itself and expects the refusal "the head is not the approved sha".
- The runner allows the effect `verdict-status` only in the state code-review (`allowedEffectsOf` in `ze-factory/domain/process-rules/src/transition-rows.ts`). A red-review run cannot set the status.
- The check of #1972 (`packages/tools/queue-verdict/src/queue-verdict.ts`) still reads only the status and no stage. A status that someone sets outside the runner passes it. So the criterion is not met in its exact words.

Proposed rewording of criterion 3:

- Old: "the queue verdict check of #1972 refuses a head whose newest approval has `stage=red-review`, or this issue links the follow-up that does it."
- New: "**Given** a PR whose head has only an approval with `stage=red-review`, **when** a merge run asks for the effect `queue-pr`, **then** the runner refuses it."

## Proposed process change

This is the whole remaining work. It is a change of a process path, so no product plan covers it, and a person must approve it first (`ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`, section "Process changes").

Declared files: `ai-sdlc/common-knowledge/review/merge-ready.md`, and no other file.

### `ai-sdlc/common-knowledge/review/merge-ready.md`

- Who: the author of the process PR, after the approval. Only a person merges that PR.
- What: the first sentence of condition 2. The rest of the condition stays.
  - Old: "a `VERDICT: APPROVED` for this head and `review/verdict` success on it."
  - New: "a `VERDICT: APPROVED` with `stage=code-review` for this head and `review/verdict` success on it. An approval with `stage=red-review` does not count, also when it names this head."
- Where: condition 2 of the list.
- When: after the approval, in the one open process PR, or in a new one when none is open.
- Why: criterion 2. When GREEN changes no file, the RED commit is the head, and a red-review approval names the same sha.
- How: one text edit. It adds no step and no effect. `checkQueue` already enforces it.

Class of the finding: instruction. The old sentence allows two readings, and one of them accepts a red-review approval.

RED files: none

## Decisions

- DL-219: "Every decision is enforced by lint or a process rule". The check is `checkQueue` with `[RCK-14]`, and the rule is the new sentence.
- DL-311 (#2047) covers the check of #1972. This change does not touch it.

## Measurements

No test ran for this text. The evidence is the code and the spec as read at the Base commit. The plan-base check ran on the text before this edit and ended with exit code 1: no `Base:` line, and the two old paths are not on main.
