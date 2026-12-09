---
'@better-effect/cli': patch
---

Every object and array that the cli exports is now frozen. A write to `MIGRATION_DEFAULTS` is refused as on any frozen object, and the old read-only message is gone.
