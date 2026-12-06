---
'@better-effect/cli': patch
---

The upgrade pipeline and its stages leave raw try and catch, throw and promise handlers to the airlock helper and a named failure, and their doc comments are removed, so the API report only gains `(undocumented)` markers. The exit codes, stage list, notes and record of an upgrade run are unchanged.
