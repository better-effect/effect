---
'@better-effect/cli': patch
---

The agent step of `better-effect check --fix` now runs from a package folder of a git repository, not only from its root: the check and the agent work in the same folder of the isolated checkout, and a change outside it is rejected. The checkout gets the `node_modules` of the root, of the project folder and of each tracked package, so typed findings that need them are counted there as in the working tree. A folder that cannot be linked or read stops the run before anything is written.
