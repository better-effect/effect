---
'@better-effect/cli': patch
---

`better-effect upgrade --polish[=<harness>]` runs the polish loop.
`--polish` or `--polish=auto` uses the first installed harness.
`--polish=<harness>` names one of `claude-code`, `codex`, `cursor` or `gemini`.
Without the flag no agent starts.
