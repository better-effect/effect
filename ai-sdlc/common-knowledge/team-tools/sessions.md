# Session actions

- List the sessions: `sessions.list`. Read one: `sessions.read`.
- Wake a session with fresh context: `sessions.wake-fresh`.
- Start a session: `sessions.start-inside` or `sessions.start-outside`. A session for tests or implementation gets its own worktree.
- Start sessions with full access.
- Check which models answer: `sessions.list-models`.
- Turn a scheduled task on or off: `sessions.switch-scheduled-task`. Never change its prompt.
- Before a fresh wake, check that the session runs no turn and no background task.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
