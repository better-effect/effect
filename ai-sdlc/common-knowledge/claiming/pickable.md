# Pickable

This section applies to the stage roles: planner, plan reviewer, test writer, test reviewer, implementer and code reviewer. The other roles act on a schedule or a trigger (`ai-sdlc/common-knowledge/staffing/`).

An issue is pickable for a role when all of these hold:

1. it is open and has that role's `stage:*` label (code review: `stage:code-review` or `stage:merge`).
2. it has no `wait:owner`.
3. nobody holds a live claim for that stage (`ai-sdlc/common-knowledge/claiming/claiming.md` says when a claim is live).
4. every issue on its `Depends on` line is closed. One exception: the author stages (plan, red, green) ignore an open `kind:decision` issue that `ai-sdlc/responsibilities/any-stage/file-a-decision-question.md` or `ai-sdlc/responsibilities/any-stage/escalate-to-a-person.md` added, so `[fix]` work goes on. Review stages never ignore it.
5. code review only: the PR is ready and its checks have finished (`ai-sdlc/common-knowledge/review/merge-ready.md`). A missing or pending expected check means not pickable yet.

Order, one order for every role: first the issues that have an open PR (review them, fix them, resolve conflicts, queue the merge-ready ones), then the issues without one. Within each of the two groups: by priority, `priority:hotfix` → `priority:P0` → `P1` → `P2` → `P3` (no label counts as P2). A hotfix issue comes before every other item: finish the step in hand, then take it. Within a level: `Depends on` order, then the oldest. Nothing else sorts: not the stage (`stage:merge` and `stage:code-review` are equal), not who worked on the issue before. A runbook's list of candidates (your sent-back issues, your issues free again, new issues) only says what to look at; all of them are sorted by these keys.
