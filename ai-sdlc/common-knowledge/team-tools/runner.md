# The runner

- The runner of a machine starts and holds the worker slots of that machine. It does each mechanical step of a run, and a worker session does only the judgement work of its work order.
- The files below are the spec of the runner. No file on the path of a worker session names them.
- The pick of a line, the checks before a claim, the cooldown of an item and the hold of a work limit: `ze-factory/docs/runner/claims.md`. The order and the policy that stay: `ai-sdlc/common-knowledge/claiming/pick-order.md`, `ai-sdlc/common-knowledge/claiming/pickable.md`, `ai-sdlc/common-knowledge/claiming/finish-before-start.md`, `ai-sdlc/common-knowledge/claiming/hotfix-preemption.md`, `ai-sdlc/common-knowledge/claiming/wip-limits.md`.
- Who may work an item, before the claim and before a verdict or a ready marker: `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`.
- The claim, the beat, the takeover of an expired claim and the release: `ze-factory/docs/runner/claims.md`. The rules of the holder and of the refs that stay: `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`.
- The run id, the outcomes, the paused run and the finish once: `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`.
- The worktree of an item, its prepare and its removal: `ze-factory/docs/runner/worktrees.md`. The flow that a worker keeps: `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md`.
- The gates before a push: `ai-sdlc/common-knowledge/gates/gates.md`, `ai-sdlc/common-knowledge/gates/before-every-push.md`, `ai-sdlc/common-knowledge/commands/preflight.md`, `ai-sdlc/common-knowledge/commands/red-scope-check.md`.
- A failed read or write of the tracker, and its retry: `ai-sdlc/common-knowledge/failures/failure-classes.md`, `ai-sdlc/common-knowledge/failures/failed-reads.md`.
- The trace note and the usage of a run: `ai-sdlc/common-knowledge/tracing/trace-note.md`, `ai-sdlc/common-knowledge/usage.md`.
- The work order and the result file: `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- The slots, the sessions and the stop: `ai-sdlc/common-knowledge/team-tools/slots.md`, `ai-sdlc/common-knowledge/team-tools/sessions.md`.
- Start, stop and the status of the runner: <action>runner:start</action>, <action>runner:stop</action>, <action>runner:status</action>.

<setup>

- `ai-sdlc/repository/setup/runner.md`

</setup>
