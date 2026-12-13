---
'@better-effect/cli': patch
---

The check command's checks, the dist scan and the check --fix framework are built on the core airlocks and named errors, and their doc comments are removed, so the API report only gains an `(undocumented)` marker. The dist-scan target runs node with the source condition of the workspace. Report lines, exit codes and error messages are unchanged.
