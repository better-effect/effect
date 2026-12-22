# Session actions

- The runner of each machine keeps one lasting terminal for each slot of the machine, and starts a new harness for each order. No agent starts, wakes, clears or stops a session.
- List the sessions: <action>sessions:list</action>. Read one: <action>sessions:read</action>. Read its status: <action>sessions:status</action>.
- List the slots of this machine and the run of each: <action>sessions:list-slots</action>.
- Check which models a harness offers: <action>sessions:list-models</action>.
- Export the logs of the sessions for the trace report: <action>sessions:export-logs</action>.
- Stop a run: <action>sessions:stop-run</action>. Only the runner and a person use it.
- Sessions start with full access. The runner limits what a worker session reaches: the session has no login of the tracker and no target for a push.
- An observer never starts, wakes, messages or stops a session: `ai-sdlc/common-knowledge/staffing/observer-reports.md`.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
