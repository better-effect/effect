# Code Review Rules

(Codex reads this heading by name.) Follow section 7. Report every finding against a G8 row or an acceptance criterion of the issue. Give each finding as `path:line`, the row id, and a 5W1H fix. Check first: clean room, frozen paths untouched by GREEN, no `notImplemented()` stub left in `packages/*/src` or `tools/scripts` (Q42, Q43; `no-stubs` warns everywhere and fails in the merge queue and at the GREEN handoff, Q97), the 2000-added-line hard limit (aim for at most 1000; deleted lines are free; lines of `.spec.ts` files are not counted), one concern only.
