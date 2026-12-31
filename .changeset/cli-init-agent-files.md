---
'@better-effect/cli': patch
---

`upgrade` now installs agent files for the AI coding agents it finds (Claude Code, Codex, Cursor and Gemini): a marked section in `CLAUDE.md`, `AGENTS.md` or `GEMINI.md`, and a `better-effect` skill. Text outside the markers stays as it is. With no agent found, it writes no agent file. An edited agent file keeps its owner, group and permission bits. A host without the optional `Fs.createTextLike` method leaves existing agent files as they are.
