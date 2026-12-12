# Decisions: code rules

- DL-220 (#1144): a generic TypeScript-compiler-API or plain-JS line that the clean-room check finds gets one exact allow entry. Never a pattern.
- DL-287 (#1737): a TypeScript-annotated form of such a line gets the same exact entry.
- DL-301 (#2009): no `as` type assertions in source and tools. Only `as const` and `satisfies`.
- DL-302 (#2017): the same rule holds in tests.
- DL-264 (#1492): no wildcard module syntax anywhere. Named imports and exports only.
- DL-329 (#2107): Effect code held as a test input string is data. A reviewer does not flag `import * as` in it.
- DL-51, DL-72: never say "adapter" for our own things. Say airlock, recipe or recipe package.
- DL-216 (#1089): no comments in code, tests or tools, apart from a workaround link and a tool directive with a reason.
- DL-368: a code exception to a lint rule is an inline disable at that place with a reason. Never a config-level rule off.
- DL-217 (#1121): a public export may carry one doc block. No `@example`.
- DL-219 (#1129): every decision is enforced by a lint rule, a CI check or a process rule.
- DL-180: breaking changes are allowed. No shims, no aliases, no question about a break.
- DL-173: write a changeset when an API report changes.
