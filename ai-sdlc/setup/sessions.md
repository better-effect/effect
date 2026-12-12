# Setup: the session tool

- The session tool is T3 Code.
- Code review sessions: `code-review-2` to `code-review-6`. Plan review sessions: `plan-review-1` to `plan-review-5`. The slot `code-review-7` is retired.
- The code review sessions have the activities code review and red review. The plan review sessions have the activity plan review.

<actions>

- `sessions.list`: `t3_thread_list`
- `sessions.read`: `t3_thread_read`
- `sessions.wake-fresh`: `t3_thread_send` with `freshContext`.
- `sessions.start-inside`: `delegate_task` with `isolation: "worktree"` for tests and implementation.
- `sessions.start-outside`: `t3_thread_launch` Read its schema first. Use `runtimeMode: full-access`.
- `sessions.list-models`: `orchestrator_capabilities`
- `sessions.switch-scheduled-task`: `schedule_task` with `enabled: true` or `enabled: false`.

</actions>
