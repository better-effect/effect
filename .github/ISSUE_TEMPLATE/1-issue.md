---
name: Issue
about: One concern, closed by one PR. Rules in docs/architecture/arc42/G0.md.
title: 'feat(scope): what changes'
labels: []
---

<!--
Rules (docs/architecture/arc42/G0.md): one concern per issue | one PR closes it (aim for <= 1000 added lines, hard limit 2000 added lines, generated code and `.spec.ts` files excluded, DL-296; deleted lines are free, DL-218) | main works before and after the PR | tests first (RED commit with tests only, then GREEN implementation).
Delete a surface section when it has no change, or merge unchanged surfaces into one line: "📦 Public API & types · ⚙️ Runtime & behaviour · 🔍 Lint & CLI · 📚 Docs & migration — No change."
-->

## 🎯 What

<!-- One or two sentences: the outcome, not the implementation. -->

## 🧠 Why

<!-- The problem today, with evidence (file paths, spec/decision IDs, behaviour). -->

## ✅ Acceptance criteria

<!-- A criterion names behaviour, not a file or an export, unless the issue is about that name. -->

1. **Given** …, **when** …, **then** …
2. **Given** existing callers / unmigrated code, **when** …, **then** behaviour is unchanged (or state the breaking change and migration rule)
3. **Given** the change is complete, **when** `pnpm check` runs, **then** every gate (`format-check`, `lint`, `typecheck`, `test`, `build`, `size`, `boundaries`, `clean-room`, `jscpd`, `behaviour-coverage`) passes

## 📦 Public API & types

<!-- Exported functions, types, errors (NamedError / name), options last, signal in options, millisecond durations; G2 / PC-xxx. -->

## ⚙️ Runtime & behaviour

<!-- Semantics, abort/cleanup order, edge cases, behaviour-spec / ledger IDs (S-xxx). -->

## 🔍 Lint & CLI

<!-- @better-effect/lint rules, presets, catalogue rows, migration rules, @better-effect/cli upgrade/report/check changes. -->

## 📚 Docs & migration

<!-- docs/migration, agent guide, llms-migration.txt, examples (note: docs/architecture/* is synced from Drive). -->

## 🚫 Out of scope

- <!-- Neighbouring work, with its issue or task ID. -->

## 🛠️ How (one PR closes this issue)

**Tests first (RED)**

- [ ] Failing test commit (`test(...)`, test files only) covering the Given/When/Then criteria

**Implementation (GREEN)**

- [ ] Package changes (`packages/...`) without modifying frozen RED tests
- [ ] Type tests & conformance checks where applicable
- [ ] Lint rule / preset / migration / CLI changes (if applicable)

**Verification**

- [ ] `pnpm check` passes locally and in CI

**Docs**

- [ ] … (public behaviour or migration change → migration guide / examples in the same PR)

## 📐 Standards and patterns

<!-- Standards check before design: list every applicable row from docs/architecture/arc42/G8-platform-conventions.md (PC-xx platform conventions, EA-xx engineering approaches) and how it applies. If none applies, say "none exists". A deviation is stated here with its reason and end condition. Always: ST-21 Issues · ST-22 Conventional Commits · ST-46 Clean room · EA-01 KISS (complexity <= 10, <= 8 in core; max-depth <= 3) · PC-121 meaningful names (id-length >= 2). -->

- PC-xx Name — how it applies
- EA-xx Name — how it applies

## 🔍 Code review

- Review every modified file as a whole against G8 (`docs/architecture/arc42/G8-platform-conventions.md`) and the rows above, not only the changed lines; the author brings what they touch up to standard in the same PR (boy scout rule). Bigger clean-ups → a new issue.
- Focus for this issue: <!-- the riskiest part to check (e.g. clean-room, abort/cleanup order, bundle size, type inference) -->

## ⚠️ Caveats and rollback

- <!-- Risks, limits, bundle/perf budget notes, how to undo safely. -->

## 🔗 Dependencies

**Depends on:** #… · **Blocks:** #… · **Spec / Decision:** <!-- e.g. D1 DL-xx, G2 §5, C08..C12, T-xxxx -->

## 📝 Links

Epic #… · <!-- docs/architecture/... section, related PRs -->
