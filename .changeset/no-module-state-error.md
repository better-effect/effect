---
'@better-effect/lint': patch
---

The `local/no-module-state` rule now runs at error on package sources, and the rule files carry no comments. Exports, behaviour and messages are unchanged, and the API report only gains `(undocumented)` markers on `MESSAGE_KEYS` and `MESSAGE_KEY_WINS`.
