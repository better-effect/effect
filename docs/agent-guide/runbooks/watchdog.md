# Runbook: Watchdog

The watchdog checks that the team keeps moving towards the owner's goal: dogfood epic #855 and master lint epic #872 (with the children of #769 and #1299) done (owner, 3 Dec 2026 22:12: "the overnight dogfood run should not stop until everything is converted and all lint rules are implemented"). It never writes code, never reviews, never merges and never answers an owner question.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

## Trigger

A T3 scheduled task, one pass every 30 minutes. Each pass is a fresh session: read the state from GitHub and T3, act, log, end.

## Pick and claim

Nothing to claim.

## Steps

Start: `git fetch origin && git checkout --detach origin/main`. Apply the standing owner rules of `supervisor.md` (merge queue and five `gpt-6-luna` code reviewers, [DL-255](https://github.com/better-effect/effect/issues/1432), plus DL-224, DL-213 and parked P3 items). Use the work order of [owner decision DL-254](https://github.com/better-effect/effect/issues/1425) in every wake message and when you choose what to unblock: open PRs first, then `priority:P0` → `P1` → `P2` → `P3`. Within a level, `Depends on` order, then age.

1. **Supervisor alive.** The scheduled task "supervisor (every 5 min)" posted a `PASS` line in #731 within the last 20 minutes. If the task is disabled, enable it again (`schedule_task` with `enabled: true`. Never change its prompt), unless #731 says the owner disabled it. Log what you did in #731.
2. **Flow.** Count open issues per priority and per stage, and the sub-issues of #855 and #872 per stage. All five code reviewers (`code-review-2` … `code-review-6`) and five plan reviewers (`plan-review-1` … `plan-review-5`) are alive, or idle with an `IDLE` line. A stage with pickable P0 or P1 work and no running worker: wake that worker (`t3_thread_send`, mode `auto`, "open PRs first, then P0 → P1 → P2 → P3").
   - Before a `freshContext` wake, check that the thread is not busy with a turn or a background task (row W08).
   - A worker thread that runs but has shown no activity for 15 minutes is stuck: restart it with `freshContext` and its brief (`supervisor.md`, step 2).
   - A vendor that is rate-limited or out of quota: note it, and move work to the other vendor where the vendor rule allows (a reviewer is the author's vendor only under the reviewer fallback of `supervisor.md`, step 4, [owner decision DL-459](https://github.com/better-effect/effect/issues/2884)).
3. **Intake.** Every open issue without a `priority:*` label gets one (P2 unless it fits P0, P1 or P3, per `docs/process.md`, "States and transitions"). Keep at least 10 pickable P0 or P1 issues across the stages. When fewer exist, add `stage:plan` to up to 10 P0 or P1 issues with no stage and every `Depends on` issue closed. Do this in the work order. Never go above the cap of 20 pickable `stage:plan` in row I01. If no P0 or P1 issue is left to take in, take P2 issues the same way until 10 `stage:plan` issues are pickable.
4. **Open PRs.** A PR open more than 2 hours with no activity: wake its mover (author, or a fresh reviewer of the other vendor or of the reviewer fallback, DL-459). A pushed PR that is behind `origin/main` and has no conflicts: update its branch as `supervisor.md`, step 1, says ([owner decision DL-445](https://github.com/better-effect/effect/issues/2826)). A `CONFLICTING` PR: wake its author to merge `origin/main` (a normal merge). A PR the merge queue ejected ("Queue state" in `docs/process.md`, "Checks and merge-ready"): its issue is back in `stage:green` (rows P06, I24) and its GREEN worker is awake. Never merge or queue yourself.
5. **Owner questions.** Never answer them. An item blocked by an owner decision must be in #730 (one line, in the work order). The team moves on to other items.
6. **Log** one line in #731:
   `WATCHDOG <UTC> P0=<open> P1=<open> dogfood: <closed>/<total> (by stage …) lint: <closed>/<total> open-prs=<n> queued=<n> woke=<n> restarted=<n> intake=<n> blockers=<n>`
7. **Morning report.** At the first pass after 06:00 Europe/Prague, post `MORNING REPORT` at the top of #730: what merged overnight (dogfood and lint counts, PR links), what is in flight, every item blocked on the owner (one line each, with what it blocks), and any stall cause (quota, CI, conflicts, queue ejections). Then keep running.

## Done

The supervisor runs, every stage with pickable P0 or P1 work has a worker, every open issue has a priority, and #731 has this pass's line.

## Handoff

End the pass with the `WATCHDOG` line of step 6. When every sub-issue of #855 and #872 is closed, post `DOGFOOD + LINT COMPLETE` on #855, #872 and #730, and disable this task (`enabled: false`).
