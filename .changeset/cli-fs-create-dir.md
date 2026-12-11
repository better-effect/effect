---
'@better-effect/cli': patch
---

`Fs` has a new optional member, `createDir`. It makes one folder and answers `false` when the name is taken. A custom file system without it stays valid.
