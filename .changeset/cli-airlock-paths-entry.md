---
'@better-effect/cli': patch
---

In an Nx repository with no package workspaces, `upgrade` adds one `paths` entry for the airlock library to the root TypeScript config, and files import the library by name.
