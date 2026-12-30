---
'@better-effect/cli': patch
---

The `init` stage of `upgrade` adds `be-check.jsonl` to `.gitignore` when git does not ignore it, so the report of `check` does not leave the tree dirty for the agent step of `check --fix`. A `.gitignore` that is a link, is not UTF-8 text, or cannot be read or written stays as it is, and the stage says what to add by hand.
