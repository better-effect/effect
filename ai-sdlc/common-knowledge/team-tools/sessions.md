# Session actions

- The runner of each machine keeps one lasting terminal for each slot of the machine, and starts a new harness for each order. No agent starts, wakes, clears or stops a session.
- A job reads the sessions and the slots of the machine in `inputs/team-state.json`: the state file of the runner, the last events and the output of the reports.
- Export the logs of the sessions for the trace report: <action>sessions:export-logs</action>.
- Sessions start with full access. The runner limits what a worker session reaches: the session has no login of the tracker and no target for a push.
- An observer never starts, wakes, messages or stops a session: `ai-sdlc/common-knowledge/staffing/observer-reports.md`.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
