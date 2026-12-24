# The runner

- The runner of a machine starts and holds the worker slots of that machine. It does each mechanical step of a run, and a worker session does only the judgement work of its work order.
- The spec of each mechanical step is in `ze-factory/docs/runner/README.md`. It covers the claim, the beat, the takeover and the release, the pick list and the checks before a claim, the worktrees and their prepare steps, the slots and the sessions, the gates before a push, the effects, the retry of a failed call, the trace note, the usage of a run, the job lease and the sweep log. A worker session needs none of it: its work order gives what it needs.
- The scenarios of the process routes: `ze-factory/docs/runner/process-routes-scenarios.md`.
- The files below stay in the process docs. They hold the order and the policy that the runner implements. The rows that the runner parses (the limits, the markers, the transition tables and the route files) stay in `ai-sdlc/` too.
- The order of the pick list, who may be picked and the work limits: `ai-sdlc/common-knowledge/claiming/pick-order.md`, `ai-sdlc/common-knowledge/claiming/pickable.md`, `ai-sdlc/common-knowledge/claiming/wip-limits.md`.
- Who may work an item, before the claim and before a verdict or a ready marker: `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`.
- The holder of an issue and the quarantined claim refs: `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`. The run and the slot: `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`.
- The flow that a worker keeps: `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md`.
- The gates that a worker meets: `ai-sdlc/common-knowledge/gates/gates.md`, `ai-sdlc/common-knowledge/gates/before-every-push.md`, `ai-sdlc/common-knowledge/commands/preflight.md`, `ai-sdlc/common-knowledge/commands/red-scope-check.md`.
- The classes of a failed read or write: `ai-sdlc/common-knowledge/failures/failure-classes.md`, `ai-sdlc/common-knowledge/failures/failed-reads.md`.
- The trace note and the usage of a run: `ai-sdlc/common-knowledge/tracing/trace-note.md`, `ai-sdlc/common-knowledge/usage.md`.
- The work order and the result file: `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- The slots, the sessions and the stop: `ai-sdlc/common-knowledge/team-tools/slots.md`, `ai-sdlc/common-knowledge/team-tools/sessions.md`.
- Start, stop and the status of the runner: <action>runner:start</action>, <action>runner:stop</action>, <action>runner:status</action>.

<setup>

- `ai-sdlc/repository/setup/runner.md`

</setup>
