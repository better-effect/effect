---
'@better-effect/sync': patch
---

`TaskMap.delete(key, reason?)` now returns a boolean immediately. Save the handle before deletion and await its `done` to wait for cleanup.
