# Merging

([DL-255](https://github.com/better-effect/effect/issues/1432)): the merge queue is on `main`. Code reviewers queue merge-ready PRs ("queue a merge"). An ejected PR ("Queue state", `docs/process.md`) goes back to green ("return a pr that failed to merge", "return a pr that failed to merge"). There is no merge lock: if the ref `claim/merge-0` exists in `better-effect/effect`, delete it and log it. The sweep never merges.
