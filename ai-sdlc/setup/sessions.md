# Setup: the session tool

- The session tool is T3 Code.
- A slot is one line: the agent id, the model, the vendor, the provider of the session tool, and the schedule.
- Each slot has one thread and one scheduled task in the session tool. The scheduled task is bound to the thread. A Claude or Grok slot starts a fresh session each time. A Codex slot keeps its session, because a Codex turn often ends after a few minutes: each run continues where the last one stopped. Their ids live only in the session tool, never in the repository.
- The main clone is not updated by itself. So each prompt starts with `git fetch origin && git checkout --detach origin/main`.
- The brief of a worker: "First run: git fetch origin && git checkout --detach origin/main. Then: you are worker <agent id>, model <model id>. Read AGENTS.md again from the disk. Work unattended."
- The brief of a Codex worker: "You are worker <agent id>, model <model id>. Continue your work from the step where you stopped. Do not start over and do not repeat steps that are done. When you hold no item and your last item ended with a trace note, start the next one: git fetch origin && git checkout --detach origin/main, read AGENTS.md again from the disk, and work unattended."

The slots:

- `worker-1`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes.
- `worker-2`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes.
- `worker-3`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes.
- `worker-4`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes.
- `worker-5`: model `grok-4.6`, vendor xAI, provider Grok, every 5 minutes.
- `worker-6`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes.
- `worker-7`: model `claude-sonnet-5-5`, vendor Anthropic, provider Claude, every 5 minutes.
- `worker-8`: model `glm-5.3-flash`, vendor Z.ai, provider OpenCode, every 5 minutes.
- `worker-9`: model `glm-5.3-flash`, vendor Z.ai, provider OpenCode, every 5 minutes.
- `worker-10`: model `glm-5.3-flash`, vendor Z.ai, provider OpenCode, every 5 minutes.
- `sweep`: model `gpt-6-luna`, vendor OpenAI, provider Codex, every 5 minutes. Its prompt: the fetch line, then "Read AGENTS.md again from the disk. Run a sweep."
- `polish`: model `claude-opus-5-5`, vendor Anthropic, provider Claude, every 15 minutes. Its prompt: the fetch line, then "Read AGENTS.md again from the disk. Polish the process from the traces."
- `heal`: model `gpt-6-luna`, vendor OpenAI, provider Codex, daily at 06:00. Its prompt: the fetch line, then "Read AGENTS.md again from the disk. Heal the process."

- To start an OpenCode slot: create its scheduled task unbound, run it once, stop that first run, and set the model of the new thread to the OpenCode model. Later runs use that thread and model.

<actions>

- `list`: `t3_thread_list`
- `read`: `t3_thread_read`
- `wake-fresh`: `t3_thread_send` with `freshContext`.
- `start-inside`: `delegate_task` with `isolation: "worktree"` for tests and implementation.
- `start-outside`: `t3_thread_launch` Read its schema first. Use `runtimeMode: full-access`.
- `list-models`: `orchestrator_capabilities`
- `export-logs`: `cp ~/.claude/projects/<project>/<session>.jsonl <folder>/` This is for a session of Claude Code. No export of a T3 Code thread to a file is known yet.
- `switch-scheduled-task`: `schedule_task` with `enabled: true` or `enabled: false`.

</actions>
