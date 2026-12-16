---
'@better-effect/lint': minor
'@better-effect/cli': patch
---

The lint package holds no path of the repository that builds it, and no knowledge of its layout. The
public `CatalogueRow` type has no `internal` field any more: the repository config says where each
rule runs, with which files and options. Breaking for `@better-effect/lint/internal` (this
repository only): `repoConfigs` and `SCOPE_NAMES` are gone. `gateBlocks`, `rootBlocks` and
`repoConfigsFor` take a `RepoSettings` value: the scope map, the block order, a `settingsOf(row)`
function and the borrowed rule rows. The new exports are `scopeRef`, `deepFreeze`, `NAMING_OPTIONS`,
`STRICT_BOOLEAN_OPTIONS`, and the types `RepoSettings`, `RepoLayout`, `Scope`, `ScopeRef`, `Scopes`,
`InternalSetting`, `InternalGate`, `InternalLevel` and `LintHost`. The new rule `no-repo-paths`
reports a string, template or regular expression literal, a GitHub file URL or a built path that
names a top-level folder from its `folders` option; in a regular expression it finds the folder at
the start of any path segment. `no-wire-deps` finds the wire package by the name in the nearest
`package.json`. `airlock-at-edges` and `unwrap-at-edges` have no repository modules by default,
`no-generic-error` takes the new `kernelDirs` option, and `no-io-outside-op` judges every file that
the config gives it. `better-effect check --fix` finds a relative airlock import by the name of the
package that holds it, and `--agent` and the airlock fix read the shared companion files of a rule
from `better-effect.companions` in the `package.json` of the repository root.
