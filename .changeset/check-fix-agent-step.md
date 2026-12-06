---
'@better-effect/cli': patch
---

`better-effect check --fix --agent=claude|codex [files...]` hands the findings that step 1 leaves to a local AI agent, in batches, on the given files only. The agent edits an isolated checkout under its own sandbox; a batch that lowers the findings is committed by `better-effect` from that checkout, any other batch is dropped before it reaches the working tree. It runs from the root of a git repository with a clean working tree. Batch commits are made with `git commit-tree`, so no commit hook runs for them and they are not signed. `CheckOptions` gains `fixAgent` and `files`, and the `Fs` port gains an optional `link` member.
