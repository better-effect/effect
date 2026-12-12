# Merging

([DL-255](https://github.com/better-effect/effect/issues/1432)): the merge queue is on `main`. Code reviewers queue merge-ready PRs (`ai-sdlc/responsibilities/merge/queue-a-merge.md`). An ejected PR ("Queue state", `docs/process.md`) goes back to green (`ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`, `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`). There is no merge lock: if the ref `claim/merge-0` exists in `better-effect/effect`, delete it and log it. The sweep never merges.
