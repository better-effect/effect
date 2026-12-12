# Setup: the session tool

- The session tool is T3 Code.
- A slot is one line: the agent id, the model, the vendor, the provider of the session tool, and the schedule.
- Each slot has one thread and one scheduled task. A person creates both at the cutover and adds their references to the line.
- The brief of a slot: "You are worker <agent id>, model <model id>. Read AGENTS.md. Work unattended."

The slots:

- `worker-1`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes.
- `worker-2`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes.
- `worker-3`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes.
- `worker-4`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes.
- `worker-5`: model `grok-4.6`, vendor xAI, provider Grok, every 5 minutes.
- `worker-6`: model `opencode-go/deepseek-v4.1-flash`, vendor DeepSeek, provider OpenCode, every 5 minutes.
- `sweep`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes. Its prompt: "Read AGENTS.md. Run a sweep."
- `heal`: model `gpt-6-luna`, vendor OpenAI, provider Codex, once a day. Its prompt: "Read AGENTS.md. Heal the process."

<actions>

- `sessions.list`: `t3_thread_list`
- `sessions.read`: `t3_thread_read`
- `sessions.wake-fresh`: `t3_thread_send` with `freshContext`.
- `sessions.start-inside`: `delegate_task` with `isolation: "worktree"` for tests and implementation.
- `sessions.start-outside`: `t3_thread_launch` Read its schema first. Use `runtimeMode: full-access`.
- `sessions.list-models`: `orchestrator_capabilities`
- `sessions.export-logs`: `cp ~/.claude/projects/<project>/<session>.jsonl <folder>/` This is for a session of Claude Code. No export of a T3 Code thread to a file is known yet.
- `sessions.switch-scheduled-task`: `schedule_task` with `enabled: true` or `enabled: false`.

</actions>
