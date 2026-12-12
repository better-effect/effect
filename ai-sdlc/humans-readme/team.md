# The team and staffing

## The team

The team is a set of roles. A role is one job with one runbook in `docs/agent-guide/runbooks/`. Every runbook has the same five parts: trigger, pick and claim, steps, done, handoff. Sessions run on several machines and coordinate only through the issue tracker.

Work belongs to a role, never to the worker who started it. When a worker stops, or its lease expires, any free worker of the same role takes the work over.

Each role below has a short definition, its runbook, recommended models and its responsibilities, grouped like a RACI matrix:

- **Responsible:** the role does this work.
- **Accountable:** the role answers for this result. Each result has one accountable role.
- **Consulted:** another role asks this role before or during its work.
- **Informed:** the role learns the outcome.

The recommended models are a starting point, not a rule. The provisioner picks the models from the slots the team has, within the constraints of section "Staffing". Terms such as claim, lease, slot and frozen tests are defined in the [glossary](agent-guide/glossary.md).

### Systems that act

- The merge queue runs the full check on each queued PR, then merges it or ejects it.
- The tracker closes the issue when its PR merges.

Not assigned yet: no role is responsible for a failed check or a conflict on a draft PR whose issue is still in planning, plan review or RED review.

## Staffing

Every session is continuous: it works, waits for work, and works again. A session holds one role or several. Roles with a scheduled check run that check inside their session on a fixed interval. The provisioner assigns roles to the slots the team offers.

- **Other vendor:** A reviewer runs on a model from another vendor than the author of the work it reviews. When none is available, use the fallback of section "Reviews and verdicts" (DL-459).
- **GPT models:** `gpt-6-luna` with reasoning effort `high` is the only GPT model for any activity, subagents included (#1843). Never start or wake another GPT model.
- **Two workers:** The test writer and the implementer of one issue are different workers.
- **Combining roles:** One session may hold several roles only if none of them reviews work that another of them writes.
- **Model tier:** Architecture planning and plan review run on a top-tier model. Code review runs on a top-tier model or on a model recommended for review. The other roles run on a recommended-tier model or above. While `gpt-6-luna` is the only GPT model, it counts as top tier for plan review and code review (#2113).
- **Scheduled check:** The supervisor checks every 5 minutes. The watchdog checks every 30 minutes. The naming pass runs every 15 minutes. The provisioner checks when slots change and when a stage stays the bottleneck.
- **Worker id:** Each session has one worker id: `<login>/<machine>/<roles>-<slot>`. A subagent has no id and works under its parent's claim.

While slots are limited ([owner decision DL-344](https://github.com/better-effect/effect/issues/2175)), the provisioner assigns every slot to getting open PRs merged: code review and the merge queue, conflicts, red CI, and the RED, GREEN and plan steps of issues with an open PR. No slot plans or plan-reviews an issue without an open PR until the open PRs are merged or the owner says otherwise. Two kinds of issue stay pickable during this pause ([owner decision DL-398](https://github.com/better-effect/effect/issues/2532)): every `priority:P0` issue, and every issue that an open PR waits on through a `Depends on` line. Pickable rule 4 does not change.

Review staffing ([#1843](https://github.com/better-effect/effect/issues/1843), [#2113](https://github.com/better-effect/effect/issues/2113)): five `gpt-6-luna` sessions do code review, `code-review-2` … `code-review-6`. They take `stage:code-review` and `stage:merge`, then `stage:red-review`, and no plan review or planning. Five `gpt-6-luna` sessions do plan review, `plan-review-1` … `plan-review-5`. A plan an OpenAI model wrote goes to a Claude plan reviewer. While PR review or plan review is pickable, at least 5 `gpt-6-luna` sessions run, with dogfood (#855 and its `Depends on` chain) and #1747 plans first. The slot `code-review-7` is retired.

A brief is one line: the worker id, the model, the roles, and "read `AGENTS.md` and the runbook of each role".

