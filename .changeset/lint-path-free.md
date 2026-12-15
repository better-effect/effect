---
'@better-effect/lint': minor
'@better-effect/cli': patch
---

The lint package holds no path of the repository that builds it. Breaking for
`@better-effect/lint/internal` (this repository only): `repoConfigs` is gone; use
`repoConfigsFor(scopes)`. `gateBlocks` and `rootBlocks` take a `Scopes` map as their last argument,
and `changedHints`, `SCOPE_NAMES` and the `Scopes` and `ScopeName` types are new exports. A row
names its files by scope name, and the repository config gives the globs. The new rule
`no-repo-paths` reports a string, template or regular expression literal, a GitHub file URL or a
built path whose first segment is a top-level folder named in its `folders` option.
`airlock-at-edges` and `unwrap-at-edges` have no repository modules by default, `no-generic-error`
takes the new `kernelDirs` option, and `no-io-outside-op` judges every file that the config gives
it. `better-effect check --fix --agent` and the airlock fix read the shared companion files of a
rule from `better-effect.companions` in the `package.json` of the repository root.
