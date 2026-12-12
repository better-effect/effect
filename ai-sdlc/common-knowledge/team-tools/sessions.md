# Session actions

- List the sessions: <action>sessions:list</action>. Read one: <action>sessions:read</action>.
- Wake a session with fresh context: <action>sessions:wake-fresh</action>.
- Start a session: <action>sessions:start-inside</action> or <action>sessions:start-outside</action>. A session for tests or implementation gets its own worktree.
- Start sessions with full access.
- Check which models answer: <action>sessions:list-models</action>.
- Turn a scheduled task on or off: <action>sessions:switch-scheduled-task</action>. Never change its prompt.
- Before a fresh wake, check that the session runs no turn and no background task.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
