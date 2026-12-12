# The merge queue is on main

The code reviewer adds a merge-ready PR to the queue (`ai-sdlc/responsibilities/code-review/approve-code.md`, `ai-sdlc/responsibilities/merge/queue-a-merge.md`); the queue runs the full check and merges or ejects it (`ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`). There is no merge lock: `claim/merge-0` is retired. The sweep never merges.
