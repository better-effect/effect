# Session tools

- List the sessions: `t3_thread_list`. Read one: `t3_thread_read`.
- Wake a session with fresh context: `t3_thread_send` with `freshContext`.
- Start a session inside T3: `delegate_task`, with `isolation: "worktree"` for tests and implementation.
- Start a session from outside: `t3_thread_launch`. Read its schema first.
- Start sessions with `runtimeMode: full-access`.
- Check which models answer: `orchestrator_capabilities`.
- A scheduled task: `schedule_task` with `enabled: true` or `enabled: false`. Never change its prompt.
- Before a fresh wake, check that the session runs no turn and no background task.
