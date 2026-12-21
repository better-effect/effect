# Session actions

- List the sessions: <action>sessions:list</action>. Read one: <action>sessions:read</action>.
- Wake a session with fresh context: <action>sessions:wake-fresh</action>.
- Start a session: <action>sessions:start-inside</action> or <action>sessions:start-outside</action>. A session for tests or implementation gets its own worktree.
- Start sessions with full access.
- Check which models answer: <action>sessions:list-models</action>.
- Turn a scheduled task on or off: <action>sessions:switch-scheduled-task</action>. Never change its prompt.
- List the slots and the runs of each: <action>sessions:list-slots</action>.
- Stop a stuck run: <action>sessions:stop-run</action>. Start the run of a slot now: <action>sessions:run-now</action>.
- Before a fresh wake, check that the session runs no turn and no background task.
- An observer never uses the actions that start, wake or message a session: `ai-sdlc/common-knowledge/staffing/observer-reports.md`. A request of a person to start agents may use them.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
