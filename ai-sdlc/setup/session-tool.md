# Setup: the session tool

- The session tool is T3 Code.
- List the sessions: `t3_thread_list`. Read one: `t3_thread_read`.
- Wake a session with fresh context: `t3_thread_send` with `freshContext`.
- Start a session from inside the tool: `delegate_task`, with `isolation: "worktree"` for tests and implementation.
- Start a session from outside: `t3_thread_launch`. Read its schema first.
- Full access: `runtimeMode: full-access`.
- Check which models answer: `orchestrator_capabilities`.
- A scheduled task: `schedule_task` with `enabled: true` or `enabled: false`.
- Claude Code sets `NX_CACHE_DIRECTORY` through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not.
