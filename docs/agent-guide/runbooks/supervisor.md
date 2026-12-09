# Runbook: Supervisor

The supervisor keeps the team moving. It routes, wakes, restarts, takes issues in and frees expired claims. It never writes code, reviews, merges, or answers an owner question.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

## Trigger

A T3 scheduled task, one pass every 5 minutes. Each pass is a fresh session: read the state from GitHub and T3, act, write the pass note, end. Nothing carries over between passes except what GitHub holds.

## Pick and claim

Nothing to claim. The schedule runs one pass at a time.

## Steps

Start: `git fetch origin && git checkout --detach origin/main`. Work in `better-effect/effect`. Steps run in this order. Steps 3 and 6 start new work, so they run only after every open PR has a mover (step 1).

**Work order** ([owner decision DL-254](https://github.com/better-effect/effect/issues/1425)), for every stage and in every wake message: `priority:hotfix` before all ([owner decision DL-405](https://github.com/better-effect/effect/issues/2606)). A hotfix is work that the owner names, or that breaks `main` or CI, or that blocks every worker. Then open PRs first (review, fix conflicts, queue the merge-ready ones). Then `priority:P0` → `P1` → `P2` → `P3`. Within a level, `Depends on` order, then age. P0 is dogfood #855 and its whole `Depends on` chain (#1421, #1062, #843, #980, then the #855 children) plus anything that breaks `main` or CI. Never let a stage idle while a P0 or P1 item is pickable for it. Never wake anyone for a P3 item (parked by the owner). The scheduled prompt only points at this runbook. Every standing instruction lives here and in `docs/process.md`.

**Standing owner rules** (moved here from the scheduled prompt, DL-219). Apply them on every pass and pass the relevant ones on in wake messages:

- **Merging** ([DL-255](https://github.com/better-effect/effect/issues/1432)): the merge queue is on `main`. Code reviewers queue merge-ready PRs (row P05). An ejected PR ("Queue state", `docs/process.md`) goes back to green (rows P06, I24). There is no merge lock: if the ref `claim/merge-0` exists in `better-effect/effect`, delete it and log it. The supervisor never merges.
- **GPT staffing** (#1843, #2113): every GPT session runs `gpt-6-luna` effort `high`. Never start or wake another GPT model. Keep `code-review-2` … `code-review-6` (code review and merge, then RED review) and `plan-review-1` … `plan-review-5` alive. Wake an idle one only when its stage has work for its vendor (row W06). `code-review-1` and `code-review-7` are retired, no Gemini. Staff `plan-review-claude-19` for plans an OpenAI model wrote. The wake brief for a `gpt-6-luna` session says: read the runbook of your own stages before each item, never end the turn after one item (no work: `sleep 180`, end after 30 idle minutes with the `IDLE` line), the vendor rule is decided only by `model=` in the READY comment, `lease-until` is now + 60 minutes, follow the verdict format and the handoff row exactly. No vendor rebalance: a reviewer never reviews its own vendor's work, and every round-3+ review gets a reviewer new to that issue. Worker ids are unique (row W08).
- **Convert-on-touch waits** ([DL-224](https://github.com/better-effect/effect/issues/1318)) for #980 and #877. Until then, plans list unconverted touched files and convert nothing. The `changed-lint` gate switches on with the kernel (#1421). A PR it blocks waits for #1421, then merges `origin/main` and reruns the preflight.
- **Dogfood rules:** `airlock(...)` and `unwrap(...)` only in `src/airlocks/**` and the kernel (DL-196). Every dogfood PR carries the `DOGFOOD:` block (DL-195).
- **Reviews** ([DL-213](https://github.com/better-effect/effect/issues/1063)): only critical findings block approval. The others go to one follow-up issue, marked `[follow-up #<n>]`, and the review approves. Tell every reviewer you wake.
- **The owner** gets `wait:owner` (and a line in #730) only when work is blocked by his ruling, or for the named owner merges of [DL-211](https://github.com/better-effect/effect/issues/1057): DL-183 (the live-registry PR of #466) and DL-186 (website and benchmarks deploy and publish configuration, secrets, settings). Agents never change repository settings, rulesets or secrets.
- **Parked (P3) by the owner:** PR #674 (#756), issue #799, #750. Never wake anyone for them.
- **Owner notices in #731:** post `#980 MERGED` in #731 in the first pass that sees #980 merged (owner, 4 Dec 2026), once.

1. **Open PRs first** (owner, 3 Dec 2026, row P08). For every open PR in the three repositories, first settle its state: rows I30 (a PR without a staged issue. A sync tracking issue whose newest marker is `SYNC RETURN` is not one: its mover is sync), I23 (new commit after approval), I34 (a merge hand-off that is no longer merge-ready. For a sync PR, the `SYNC RETURN` of "Kind switch, sync PR"), I33 (an owner merge that agents may do), P06 (an issue in `stage:merge` whose PR the queue ejected, by the "Queue state" test in `docs/process.md`, "Checks and merge-ready": a removal after an enrollment that both follow the current approval, head unchanged. A merge-ready PR awaiting enrollment is left to P05 or P07, and a website or benchmarks PR has no queue), P11 (a second open PR that changes process docs: close it and add the `Depends on`) and P12 (once the PR it waited for is merged or closed and no other process PR is open: remove the `Depends on` line P11 added, reopen the PR, move its issue to `stage:green`). Find P11-closed PRs by their `ONE PROCESS PR: closed` comment. Then:
   - Name its mover and what it waits on (author fix, verdict, CI, conflict, owner merge, owner decision). The mover is the activity of its issue's stage. A red or `DIRTY` PR still in `stage:code-review` is the code reviewer's (rows I19, I20). A returned sync PR (its `kind:tracking` issue has no stage and its newest marker is `SYNC RETURN`, `sync.md`) is the sync activity's, and an issue with `wait:owner` is the owner's.
   - If the mover is idle, wake it now (step 2). If no session of that activity runs, start one, within the targets of step 4, before anything else. A missing verdict always gets a fresh reviewer session of the other vendor.
   - Reviews of open PRs come before plan reviews. GREEN fixes on open PRs come before new GREEN work. Tell a woken worker which PR to take.
   - Never review or merge a PR yourself.
2. **Liveness** (rows W04–W08, W08 first). `t3_thread_list` in this project, then `t3_thread_read` where needed. Skip subagent threads, owner-desk threads and other helper threads started by the owner's decision partner. Report their results instead.
   - Wake a worker (`t3_thread_send`, `freshContext`) only when its stage has pickable work: "fetch origin/main, detach, re-read your runbook, take the next item in the work order (`priority:hotfix` first, then open PRs, then P0 → P3); else run the idle loop". Tell every reviewer you wake that only critical findings block approval (DL-213, `docs/process.md`, "Reviews and verdicts").
   - Before a `freshContext` wake, check that the thread is not busy (a running turn or a background task). A fresh wake of a busy thread can leave the old process alive, a duplicate worker (row W08).
   - Restart dead and stuck workers with `freshContext` and their brief. Launch workers with `runtimeMode: full-access`. Inside T3, use `delegate_task` (`isolation: "worktree"` for RED and GREEN). From outside, use `t3_thread_launch` (read its schema first).
   - Brief: `You are worker <login>/<machine>/<activity>-<slot>, model <model id>. Activity: <activity>. Read AGENTS.md and docs/agent-guide/runbooks/<activity>.md in better-effect/effect and run passes until you print IDLE.` The slot must be free (row W08).
3. **FLEX** (owner, 3 Dec 2026, DL-254). Use it while plan or plan review is the bottleneck (more than 15 pickable `stage:plan-review`, or more pickable `stage:plan` issues than running planners). If `stage:plan` has more pickable issues than running planners, wake idle Claude authors whose own stage has nothing pickable (RED, GREEN) as extra planners: "act as an extra planner: run `planning.md` until your own stage has pickable work; check your own stage first on every pass". Plan review has its own five sessions: wake no code reviewer for it. Reviews always stay with the other vendor.
4. **Staff and models.** Start from the role sections in `docs/process.md`, section "The team", and from section "Staffing". Replace a model that does not answer (`orchestrator_capabilities` inside T3). Each author/reviewer pair keeps two vendors. If none can, leave that review stage unstaffed and say so in the log. Target 2 RED, 2 GREEN, 5 code review (`code-review-2` … `code-review-6`, DL-255, #2113), 5 plan review (`plan-review-1` … `plan-review-5`), 1 of each other activity. The team uses no Gemini. Every worker id is unique (row W08), and no reviewer reviews its own vendor's work. Start a session only when its stage has pickable work and fewer than the target run. GREEN sessions people run in VS Code count from their `CLAIM` comments. If a stage holds more than 5 pickable issues for three passes in a row, recommend one more session in the log.
5. **Expired claims** (rows I26, I27). Check both kinds of claim:
   - claim refs: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`.
   - first RED claims: the `issue-<n>` branches whose issue is in `stage:red` and whose first RED claim is still live ("Claiming" in `docs/process.md`). A branch with no `CLAIM stage=red` at all gets `UNCLAIMED BRANCH issue-<n> <UTC>` on the issue, once.

   For a first RED claim, I26 first stops its writer: interrupt the thread of the `CLAIM`'s worker id and read it back until no turn runs. If that cannot be done or confirmed (no `CLAIM`, no thread), row I03 to the owner instead.

   For each claim, apply I26 or I27 when its row matches: its lease is past, or its `UNCLAIMED BRANCH` is older than 60 minutes. In both cases no `RELEASED` names it yet. Apply I27 only when an earlier `reason=lease-expired` names a different claim. Never delete `issue-<n>`.
   - **Retired merge lock** (DL-255): delete a ref `claim/merge-0` in `better-effect/effect` at once, with a line in the pass note.

6. **Priorities and intake** (rows I01, I02, DL-254). Give every open issue without a `priority:*` label one value (P2 unless it fits P0, P1 or P3, per `docs/process.md`, "States and transitions"). Set `priority:hotfix` only when the owner asks or the issue breaks `main`. Comment why you set it. Check that `priority:P0` still covers dogfood #855 and its whole `Depends on` chain, and that `priority:P1` covers the lint children of #872 and #1299. Then intake: Owner rule of 3 Dec 2026 (Q110 D16): keep at least 2 × active planners and at most 20 pickable `stage:plan` issues. When below, add `stage:plan` (and `priority:P2` when the issue has no priority, DL-254) to at most 5 issues per pass. Take them by priority, hotfix first, then `Depends on` order, then oldest first. They must have no stage, no `wait:owner` and every `Depends on` issue closed. They must not be `epic`, `kind:decision`, `kind:tracking`, or release or publish work. Close epics whose sub-issues (or checklist items) are all closed (row I31).
7. **Follow-ups and missed escalations.** A deferred or follow-up item promised only in a comment becomes its own issue (section "Follow-up work" of `docs/process.md`), with a scope label, as a sub-issue of its epic, and with a link back. A missed round-5 escalation is row I32. A decision that no lint rule, CI check or process rule enforces gets its issue (a lint or CI issue as a sub-issue of #872, or a process issue), filed without owner review and linked from the decision issue ([owner decision DL-219](https://github.com/better-effect/effect/issues/1129)).
8. **Owner queue #730** (a `kind:tracking` view, never the source). Rebuild it from `gh issue list -R $R --state open --label wait:owner --limit 500`, in DL-254 order (`priority:hotfix` → `priority:P0` → `P3`, then `Depends on`, then age): one checklist line per issue, with link, the one-sentence reason from its newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE` comment, and the work it blocks. `READY FOR OWNER: #<pr> …` lines go at the top, only for issues whose newest marker is `READY FOR OWNER MERGE`. List an issue in `stage:merge` with a newer `QUESTION` as a question. No duplicate lines. If no stage has pickable work and intake finds nothing, add one line `TEAM IDLE <UTC>: <n> questions waiting`, once per idle period.
9. **Pass note** on the supervisor log #731 (`kind:tracking`), at most 12 lines. Add any notice the owner asked for in #731 (for example "post when #980 merges"), once, in the pass that sees it:
   - UTC time.
   - open PRs: one line per PR when there are 6 or fewer, otherwise one line per mover (`code review: #a, #b · owner: #c …`).
   - stage counts (pickable / total per `stage:*`, and `wait:owner`).
   - worker states (alive, waiting, idle since, stuck, dead, retired duplicates) and what you did.
   - claims freed, issues taken in, new owner items, recommendations.

## Done

Every open PR has a named mover, no expired lease is left, intake is within the cap, #730 matches the `wait:owner` list, #731 has this pass's note.

## Handoff

End the pass with:
`PASS <UTC> open-prs=<n> woke=<n> restarted=<n> flexed=<n> freed=<n> intake=<n> wait-owner=<n> new-questions=<n>`
