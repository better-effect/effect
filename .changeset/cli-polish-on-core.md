---
'@better-effect/cli': patch
---

The polish loop and its launchers are built on the core airlocks and named errors, and their doc comments are removed, so the API report only gains `(undocumented)` markers. A failed git call, a failed launcher process and a rejected harness version probe now fail with `PolishGitError`, `PolishLaunchError` and `PolishHarnessVersionError`. Loop results, exit codes and error messages are unchanged.
