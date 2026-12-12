# Setup: the session tool

- The session tool is T3 Code.
- A slot is one line: the agent id, the model, the vendor, the provider of the session tool, and the schedule.
- Each slot has one thread and one scheduled task. The scheduled task is bound to the thread and starts a fresh session each time.
- The main clone is not updated by itself. So each prompt starts with `git fetch origin && git checkout --detach origin/main`.
- The brief of a worker: "First run: git fetch origin && git checkout --detach origin/main. Then: you are worker <agent id>, model <model id>. Read AGENTS.md again from the disk. Work unattended."

The slots:

- `worker-1`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes. Scheduled task `scheduled-task:e9dd18e3-091c-4649-9b8e-419b0564259d`.
- `worker-2`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes. Scheduled task `scheduled-task:8e9236d6-fbc3-4513-99f8-e3cd73fb1ae1`.
- `worker-3`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes. Scheduled task `scheduled-task:6a846119-51ca-469e-8326-cb432f4ca7b8`.
- `worker-4`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes. Scheduled task `scheduled-task:3e75d100-391b-4d1e-aad8-6b05a29defc7`.
- `worker-5`: model `grok-4.6`, vendor xAI, provider Grok, every 5 minutes. Scheduled task `scheduled-task:2366b586-0c0b-4d4d-84b2-103971ebd171`.
- `sweep`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes. Scheduled task `scheduled-task:f12c9f3f-e317-440e-8090-23ef733d7c39`. Its prompt: the fetch line, then "Read AGENTS.md again from the disk. Run a sweep."
- `heal`: model `gpt-6-luna`, vendor OpenAI, provider Codex, daily at 06:00. Scheduled task `scheduled-task:919dc58d-d1f2-4ade-84f4-f97cf0b64d05`. Its prompt: the fetch line, then "Read AGENTS.md again from the disk. Heal the process."

- The provider OpenCode cannot bind a scheduled task to its thread. So the team has no DeepSeek slot yet.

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
