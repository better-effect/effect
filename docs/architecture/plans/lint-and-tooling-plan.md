> Synced from Google Drive (master) on 2026-12-16; do not edit here — edit on Drive.

# better-effect: lint and tooling plan

Status: draft for review, 29 Nov 2026. Inputs: `phase3/VOICE-DECISIONS-2026-11-29.md` (QG-10 lint rules, QG-11 borrowed rule sets, Tooling) and `phase2/api/lint.md` (the 31-rule catalogue, not edited). Everything below that says "verified" was checked on 29 Nov 2026 with `npm view`, by reading the published package contents, or by running the tool in a scratch project (`/tmp/spike`, `/tmp/rts`, not part of the repo). Unverified items are marked and listed in section 7.

Hard rules applied: TypeScript only (never Python), nothing Effect-based, permissive licences only, erasable-syntax-only TS, Markdown + Mermaid, English only.

**Propagation pass, 29 Nov 2026 (evening).** This version carries the evening decisions of D1: DL-05 (no packages that depend on a library, recipes), DL-27 (`run` is the only runner and never throws; `runOrThrow` removed), DL-28 (scope exit default abort, rule `explicit-scope-exit`), DL-29 (`fromPromise` removed, inline airlock), DL-31 (`@better-effect/cli`), DL-32 (`wire` lazy, typed build failures), DL-33 (retry defaults, rule `no-instant-network-retry`), DL-34 (native first, `deferred` removed), DL-36 (Node ≥ 24, WinterTC Minimum Common Web API, rule `core-mcwa-only`) and DL-37 (no top-level await). What changed is recorded in section 3.5. The rule and preset counts are produced from the tables of section 3 by `phase3/scripts-prop/lint-migration-g8/recount-lint.mjs`. Not decided and left open here: the proposed rules `explicit-concurrency` and `race-semantics` (Q-P3-23).

**Pass 4, 30 Nov 2026.** This version carries the decisions of D1 §2b (DL-41 to DL-62) and G8 §3b/§3c (EA-01 to EA-15, PC-117 to PC-119). What changed is recorded in section 3.6. In short:

- New rules: 56 `no-conflicting-dep-names` (DL-47), 57 `unwrap-at-edges` (DL-62), 58 `no-underscore-tag` (DL-58, PC-118), 59 `no-unused-deps` (G8 EA-07), 60 `race-semantics` (DL-59; it was proposal P2).
- Changed rules: 42 `name-your-ops` is an error (DL-50); 48 `no-unsafe-transient` checks the `transient` flag on error classes and rejects SQL deadlock errors on a statement-level airlock (DL-54); rows 3, 4, 8, 9, 10, 22, 39, 40 say `name` where they said `_tag` or "tag" (DL-58).
- Dropped: proposal P1 `explicit-concurrency` (DL-59: `all` is parallel by default, like `Promise.all`).
- The pre-flight command is spelled `better-effect check` (DL-49). It gains a jscpd step (Q-LT-19 decided, DL-42, EA-03) and an agent mode that prints about 10 findings per batch (a named default).
- New repository checks: every rule has a fix message (DL-49); banned word "adapter" (DL-51); `onExit` only on `scope` options (PC-119); complexity and file-size limits cite G8 EA-01 and EA-04.
- Counts (from `phase3/scripts-pass4/a4/recount-lint.mjs`): catalogue 55 → 60; recommended 45 → 49; strict 51 → 55; migrate-from-effect 47 → 52; internal 53 → 57.
- Rule names: decided later, 30 Nov (DL-65, DL-78); see the voice-decisions pass below and section 3.3.
- One finding for the coordinator: G8 EA-01 names the sonarjs cognitive-complexity rule, but `eslint-plugin-sonarjs` is excluded by the licence rule. **Decided 30 Nov (DL-70):** no sonarjs (its LICENSE file is the SONAR Source-Available License, whatever `package.json` says); ESLint core `complexity` + `max-depth` now; own clean-room rule later (LB-01).

**Voice-decisions pass, 30 Nov 2026 afternoon (D1 DL-65 to DL-80).** Rule names decided (DL-65, DL-78; section 3.3): `require-using` → `no-undisposed-handle`, `no-promise-all-in-op` → `no-promise-all-of-ops`, `no-signal-swallow` → `no-swallowed-abort`, `require-abandon-after` → `bound-hard-deadlines`, `loop-checks-signal` → `check-signal-in-loops`. Severities set (DL-78). New rules 61 `no-traced-single-op` (DL-68) and 62 `no-mixed-breakers` (DL-73). New repository checks (section 3.4): test ids (DL-69), tested reuse (DL-75), "adapter" in every current doc (DL-72), complexity without sonarjs (DL-70, backlog LB-01), jscpd thresholds (DL-71). Closed: Q-LT-01, -05, -20, -21, -27. New: Q-LT-30, Q-LT-31, Q-P3-48.

- Counts (from `phase3/scripts-voice3/recount-lint.mjs`, before = the h8 archive): catalogue 60 → 62; recommended 49 → 51; strict 55 → 57; migrate-from-effect 52 → 54; internal 57 → 59. Engines: L1 55 → 56, L2 4 → 4, L3 only 1 → 2.

Voice decisions of 1 Dec (DL-84 to DL-125): rows 3, 4, 9, 48, 56 renamed (DL-95); row 6 is `no-throw-in-op` (DL-122, folds `no-throw-failure`); row 39 reuses its number for `no-generic-error` (DL-122; `no-empty-catch` dropped for ESLint `no-empty`, DL-85); new rows 64 to 67 (`no-raw-library-call`, `no-magic-option-values`, `no-zod-classic-in-mini`, `no-legacy-wire-tag`); severities of rows 56 to 63 decided (DL-88, DL-95); new preset `adopt` (DL-120). Counts (from `phase3/scripts-h11/recount-lint.mjs`, before = the h10 archive): catalogue 62 → 67; recommended 51 → 55; strict 57 → 61; migrate-from-effect 54 → 59; internal 59 → 63. Engines: L1 56 → 60, L2 4 → 4, L3 only 2 → 3.

## 0. Verdict in six lines

1. **Rslint (`@rslint/core` 0.10.1, MIT) can host our custom rules that need syntax only.** They are ESLint v10-API rules in a plugin, run in a Node worker next to the native Go rules. Verified by running a plugin rule (report, `messageId`, multi-thread run) and by running `eslint-plugin-unicorn` 80.0.0 as a JS plugin.
2. **Rslint 0.10.1 cannot host our type-aware custom rules.** Its docs say plugin rules get a read-only `parserServices` with a program and type checker. The installed 0.10.1 package hands plugin rules an empty `parserServices` (verified, with both `projectService` and `project`). Only Rslint's own native Go rules see types. Five of our 67 rules need types. Four of them go to a small ESLint + typescript-eslint pass until Rslint exposes types (spike S1, re-test every Rslint release). The fifth, `no-conflicting-dep-names`, runs in the whole-program step of `better-effect check`, which loads the compiler program itself.
3. **Borrowed rules run natively on Rslint**: 68 of the 71 typescript-eslint `strict-type-checked` rules, all core limit rules (`complexity`, `max-depth`, `max-lines-per-function`, `max-params`, `max-lines`, `max-nested-callbacks`), and 113 of unicorn's 385 rules. The rest of unicorn loads as a JS plugin under a different prefix.
4. **Rstest (`@rstest/core`) fits**: Jest-style API, `context.signal`, fake timers (sinon-based), v8 and istanbul coverage, TS and ESM out of the box, Node `^20.19 || >=22.12`. Bun and Deno as runtimes for Rstest itself are not documented: unverified.
5. **Licences: all permissive** (MIT, ISC for knip, Apache-2.0 for TypeScript, BSD-2 for two transitive unicorn deps). Nothing to flag. `eslint-plugin-sonarjs` (LGPL) is excluded. Checked again on 30 Nov: version 4.2.3 is LGPL-3.0-only. G8 EA-01 names its cognitive-complexity rule; what enforces EA-01 instead is in section 4.2 (Q-LT-20). `jscpd` 5.4.3 (MIT) is added for the duplication check.
6. **Merged rule catalogue: 67 rules** (31 carried + 18 new from the voice decisions + 2 proposed migration rules + 2 for user code from the evening review + 2 for our repository only from the evening review + 5 from pass 4), 4 renames, a `migrate-from-effect` preset and a repo-only `internal` preset. Of the two rules that were proposed under Q-P3-23, `race-semantics` is now row 60 and `explicit-concurrency` is dropped (DL-59).

```mermaid
flowchart LR
  A["better-effect check"] --> B["tsc --noEmit"]
  A --> C["Rslint: borrowed rules + 60 better-effect rules"]
  A --> D["ESLint typed pass: 4 better-effect type rules"]
  A --> E["whole-program checks: no-duplicate-error-name, no-conflicting-dep-names, suggest-extract, jscpd, banned words, aliases"]
  A --> F["build with Rslib"]
  F --> G["publint"]
  F --> H["attw"]
  F --> I["api-extractor report diff"]
  F --> J["size-limit"]
  B --> K["normalise to one line per finding"]
  C --> K["normalise to one line per finding"]
  D --> K["normalise to one line per finding"]
  E --> K["normalise to one line per finding"]
  G --> K["normalise to one line per finding"]
  H --> K["normalise to one line per finding"]
  I --> K["normalise to one line per finding"]
  J --> K["normalise to one line per finding"]
```

## 1. Tooling decision table

Versions are the npm `latest` tag on 29 Nov 2026. "Last publish" is the publish date of that version.

| Tool | Version | Licence | Last publish | What we use it for | Gaps and cautions |
|---|---|---|---|---|---|
| Rstest `@rstest/core` | 0.12.6 (latest); 1.0.0-beta.1 on the `beta` tag (27 Nov) | MIT | 3 Nov (beta: 27 Nov) | Unit, type-adjacent and behaviour tests for our repo (QG-02 lazy-body test, stack-frame test, in-memory OTel exporter test). Verified: `context.signal`, `rstest.useFakeTimers` + `advanceTimersByTimeAsync`, `test.concurrent`, `using` inside a test, v8 coverage. | Pre-1.0: pin the exact version. Coverage providers are separate packages (`@rstest/coverage-v8` 0.12.6, MIT, verified; `@rstest/coverage-istanbul`). No `bench`, no `expectTypeOf` found in 0.12 docs: use tinybench and `tsc`-based type tests. Vitest migration uses `rs`/`rstest` instead of `vi`. Bun and Deno as runtimes: unverified. `signal` aborts on attempt timeout only (added in 0.11.9), not on test teardown. `@better-effect/test` stays runner-neutral (voice decision). |
| Rslib `@rslib/core` | 1.1.0 | MIT | 26 Nov | Build of every `@better-effect/*` package (ESM + d.ts, source maps, not minified for QG-02). | Metadata only: not run here. Depends on `@rsbuild/core` ~2.3.4 and `rsbuild-plugin-dts` 1.1.0; peers `typescript ^5 \|\| ^6 \|\| ^7` and optional `@microsoft/api-extractor ^7` (for bundled d.ts). Spike S2: build one package, check `exports`, `development` condition, sourcemaps, `sideEffects`. |
| Rslint `@rslint/core` | 0.10.1 | MIT (native binaries `@rslint/native-*` also MIT) | 10 Nov | Lint host for borrowed rules and for our syntax rules. `--type-check` can replace `tsc --noEmit`. `--format jsonline` feeds `better-effect check`. | 0.x: pin the exact version, expect breaking config changes. JS plugin rules get no type information (verified). No code-path analysis (`onCodePath*`), no custom parser or processor in plugin rules (docs). The package name `rslint` on npm is an unpublished 2020 name: the real package is `@rslint/core` (`@rslint/cli` 0.0.1 is an unrelated ISC stub). No `--version` flag. Built-in plugin prefixes (`@typescript-eslint`, `unicorn`, `import`, `jest`, `node`, `promise`, `react`, `react-hooks`, `jsx-a11y`, `rstest`) cannot be reused as JS-plugin prefixes. |
| TypeScript `typescript` | 7.0.2 | Apache-2.0 | 29 Nov | Compiler of record (`tsc --noEmit`). Erasable-syntax flag. | Apache-2.0 is permissive: allowed. Rslint bundles its own tsgo build (commit pin listed in its docs), so Rslint does not need the `typescript` package. |
| typescript-eslint `typescript-eslint` (+ `@typescript-eslint/utils`, `/rule-tester`) | 8.74.0 | MIT | 23 Nov | Rule authoring (`RuleCreator`), `RuleTester`, and the typed ESLint pass for our 4 type rules. | Peer `typescript >=4.8.4 <6.1.0`: no TS 7. The typed pass needs TS 5.9 or 6.0 installed next to TS 7 (Q-API-lint-04). |
| ESLint `eslint` | 10.16.0 | MIT | 27 Nov | Host for the typed pass; `RuleTester` for all our rules; the plugin API our rules are written against. | Required by unicorn 80 (`eslint >=10.4`). |
| eslint-plugin-unicorn | 80.0.0 | MIT (direct deps checked: MIT, ISC, BSD-2-Clause) | 15 Nov | Borrowed rule subset, section 4.3. | Node `>=22.13`. 385 rules, only 113 are native in Rslint; the rest run in the JS-plugin worker (verified for `no-array-reduce`). Under Rslint, load it as a JS plugin with a prefix other than `unicorn` (e.g. `uni`) and do not enable the same rule twice. Full transitive licence audit not done (Q-LT-12). |
| size-limit (+ `@size-limit/file`) | 14.3.0 | MIT | 22 Oct | Bundle-size budget per entry point (QG-08), min+gzip. | Node `^22.19 \|\| ^24.5 \|\| >=26`: sets our repo's Node floor. Use the `file` preset on Rslib output; no bundler plugin needed for pre-built ESM. |
| publint | 0.3.25 | MIT | 1 Oct | Package `exports`, `types`, `files`, source map checks on the built tarball (QG-02). | Static checks only. Run after Rslib build, with `--strict`. |
| @arethetypeswrong/cli | 0.18.5 | MIT | 9 Jul | Types-resolve-everywhere check (node16, bundler, CJS/ESM). | Oldest publish of the set (4.7 months): maintenance slower. Its core pins `typescript 5.6.1-rc`, which may not parse TS 7-era `.d.ts` output (spike S2). |
| @microsoft/api-extractor | 7.60.2 | MIT | 27 Nov | API report (`.api.md`) per package, diff in CI; feeds the duplicate/alias/banned-word API check (QG-11, QG-12) and the Rslib d.ts bundle. | Pins `typescript 6.0.3` internally: confirm it reads our TS 7-built d.ts (spike S2). |
| jscpd | 5.4.3 | MIT | 8 Nov | Copy-paste detection in `better-effect check` (step 5a). Decided: Q-LT-19, DL-42 (the policies module exists so that retry settings are not copied), G8 EA-03 (DRY within a package). | Added in pass 4, verified with `npm view` on 30 Nov (name, version, licence, `engines.node >=18`, bin `jscpd`). Not run here. Thresholds are proposals (Q-LT-21). Token-based: it finds copied blocks, not two different spellings of the same idea. |
| tinybench | 6.2.5 | MIT | 23 Nov | Benchmarks for QG-09 and the migration before/after report. | None found. Pair with `process.memoryUsage` for memory, `tsc --extendedDiagnostics` for type-check time. |
| knip | 6.49.0 | ISC | 27 Nov | Unused files, exports and dependencies; catches a stray `effect` dependency too. | ISC is permissive (not on the brief's list, same family as MIT): allowed. Needs entry config for the `development` condition export. |
| @changesets/cli | 3.1.0 | MIT | 27 Nov | Versioning and changelog (QG-06 stable). | Node `^22.11 \|\| ^24 \|\| >=26`. |

Repo Node baseline implied by the set: Node 24 (size-limit and changesets reject Node 22 older than 22.19 / 22.11; unicorn needs >=22.13). The product floor is Node ≥ 24 as well (DL-36, D-13 closed), so the repo and the product now share one floor. Not run on Node 24 here (the scratch machine has Node 22.23.5): Q-LT-12.

### 1.1 Rslint capability answers (the six questions)

| # | Question | Answer | Evidence |
|---|---|---|---|
| 1 | Custom/plugin rules in JS/TS? | **Yes**, ESLint v10 rule API (`context`, `sourceCode`, scope analysis, fixes, suggestions) in a Node worker. Not supported in plugin rules: custom parser, processor, `onCodePath*`, `Program.emit`. No documented way to write rules in Go, and Go is not an option for us. | Docs page "ESLint Plugin Compatibility"; spike: rule loaded from `rslint.config.js` and reported with `message`. Config can be `.js` or `.ts` (jiti peer dep). |
| 2 | typescript-eslint rules? | **Yes, native**: 131 `@typescript-eslint/*` rules. Of the 71 in `strict-type-checked` 8.74.0, 68 are native; **3 are not found**: `no-generated-empty-object-type`, `no-unsafe-class-instance-assignment`, `no-unsafe-enum-assignment`. | Rule keys in `@rslint/core` 0.10.1 `index.d.ts` compared with the 8.74.0 config; spike: `no-floating-promises` fired with `projectService`. |
| 3 | Core `complexity`, `max-depth`, `max-lines-per-function`, `max-params`? | **Yes, native**, plus `max-lines`, `max-statements`, `max-nested-callbacks`, `no-restricted-syntax`, `no-restricted-imports`, `no-eval`, `no-new-func`, `no-await-in-loop`. | Rule keys; spike: `complexity`, `max-depth`, `max-params` fired with the expected messages. |
| 4 | unicorn? | **Partly native**: 113 of 385 rules. All others via JS plugin (different prefix). | Rule keys; spike: `uni/no-array-reduce` fired. |
| 5 | Type-aware rules? | **Native rules: yes** (default on, `projectService` or `project`). **JS-plugin rules: no in 0.10.1** (`parserServices` is `{}`); docs describe a read-only type surface that the installed version does not provide. | Spike S1: a plugin rule reading `sourceCode.parserServices` saw no keys. The package's own source comment says rules that need types should guard `if (!services.program)`. |
| 6 | Autofix and editor? | `--fix` applies native and plugin fixes (plugin fixes: per docs, not tested by me). Rstack VS Code extension gives diagnostics, code actions, fix-on-save (docs, not tested). Output formats: `default`, `jsonline`, `github`, `gitlab`. `--type-check` runs `tsc`-equivalent diagnostics in the same pass. | Docs pages "VSCode Extension", "Output Formats", "Type Checking". |

### 1.2 Rstest capability answers

| Item | Answer | Evidence |
|---|---|---|
| Jest/Vitest-compatible API | Jest-compatible (`test`, `describe`, `expect`, hooks, snapshots, `test.concurrent`, `test.extend` fixtures). Vitest migration: `vi.*` becomes `rs.*`/`rstest.*`; some Vitest config unsupported (`sequence.shuffle`, `defineWorkspace`, async `rs.mock` factories). | Docs "Migrating from Vitest"; verified `test.concurrent` runs. |
| Fake timers | Built on `@sinonjs/fake-timers` 15 (0.11+). Verified `rstest.useFakeTimers()` and `advanceTimersByTimeAsync`. | Run in `/tmp/rts`. |
| Coverage | `v8` or `istanbul`, separate packages, thresholds, sharding merge. Verified v8 run. | Run; docs "features". |
| TS and ESM | Native (Rspack + SWC). `using` declarations in a test body ran under Node 22. | Run. |
| Node 24 | Declared `^20.19.0 \|\| >=22.12.0`, so 24 is in range. Not run on 24 here. | `package.json` engines. |
| Bun, Deno | Docs show install commands for bun and deno, but no statement that Rstest itself runs on those runtimes. **Unverified.** Plan: Bun/Deno compatibility of our library is tested by running the built `dist` under Bun and Deno with tiny smoke scripts, not through Rstest. | Docs search. |
| Test context signal | `TestContext.signal` (`AbortSignal`, aborts with the timeout error when the attempt times out; since 0.11.9), plus `onTestFinished`, `onTestFailed`, `skip`, `task`. | `index.d.ts` line "Signal aborted with the timeout error..."; docs `test.md`; run. |
| Agent-friendly output | In a non-TTY run Rstest printed a Markdown report (passed, skipped, failures). Useful for `better-effect check` as is. | Run. |

## 2. Lint architecture

### 2.1 Engines: what runs where

One rule source, two hosts. `@better-effect/lint` stays a single ESLint v10-API plugin (as in `lint.md` §1 design rule), generated from one catalogue file. Rslint loads it as a JS plugin; ESLint loads the same file.

| Lane | Engine | What runs | Why |
|---|---|---|---|
| L1 (main) | **Rslint** `--format jsonline` | (a) all borrowed rules that are native (typescript-eslint, core limits, unicorn native subset); (b) unicorn rules that are not native, as a JS plugin under prefix `uni`; (c) **60 better-effect rules** (those with `needs: syntax` or `syntax-subset`; 2 of them, `core-mcwa-only` and `no-top-level-await`, only in our own repository), as JS plugin `be`. | Fastest lane; type-aware borrowed rules work natively; our syntax rules do not need types (S-lint-04: they must not false-positive without types). |
| L2 (typed) | **ESLint 10 + typescript-eslint 8.74** | Only the 4 better-effect rules with `needs: types`: `no-orphan-promise`, `no-tag-on-data`, `no-unmapped-failure`, `no-leaky-failure-body`. Skipped entirely when none of them is enabled. | Rslint 0.10.1 gives plugin rules no type information (verified). Needs TS 5.9 or 6.0 next to TS 7 for the parser (Q-API-lint-04). When Rslint exposes types (S1 passes), L2 is deleted. |
| L3 (whole program) | `better-effect check` script, TypeScript | `no-duplicate-error-name` (global table of error names), `no-conflicting-dep-names` (one table of dep name → type over every op spec, built with the compiler program; DL-47), `suggest-extract` (counts repeated wrapper combos across files), jscpd (copied blocks, step 5a), banned-word and alias/duplicate check against the API report, `package.json` scan for `effect` / `@effect/*`. | Rules that need state across files cannot be trusted in a parallel, cached lint run (Q-API-lint-05, S-lint-05). `no-duplicate-error-name` and `suggest-extract` still ship as lint rules for editor feedback; L3 is the authority. `no-conflicting-dep-names` has no editor rule: one file never shows the conflict. |
| L0 (compiler) | `tsc --noEmit` (TS 7.0.2) | Type errors. | The compiler stays the source of truth (lint.md §9 item 2). Rslint's `--type-check` would give the same diagnostics but skips file-less ones (TS18003, TS5108, docs), so we keep `tsc` and run Rslint lint-only, in parallel. |

Alternatives considered:

- **All better-effect rules on ESLint + typescript-eslint, only borrowed rules on Rslint.** Simple, but puts 55 syntax rules on the slow lane and makes every run depend on the TS peer-range workaround. Rejected unless S1 shows the JS-plugin worker is unstable in CI.
- **Wait for Rslint to expose types and ship the 4 typed rules later.** Cleanest, but the voice decisions say G1 and G3 need lint enforcement now. Open as Q-LT-02.
- **oxlint or Biome as host.** Listed in lint.md §1; the voice decision names Rslint first ("Rstack first"). No new evidence gathered here.

Config shape (TypeScript, `rslint.config.ts`):

```ts reference
import be from "@better-effect/lint";
export default [
  {
    files: ["src/**/*.ts"],
    languageOptions: { parserOptions: { projectService: true } },
    plugins: ["@typescript-eslint", "unicorn"],      // native ports
    rules: { ...be.borrowed.recommended },           // generated from section 4
  },
  {
    files: ["src/**/*.ts"],
    plugins: { be, uni: unicornPlugin },             // JS plugins: not the built-in prefix "unicorn"
    rules: { ...be.configs.recommended.rules, ...be.borrowed.unicornWorker },
  },
];
```

`be.configs.*` is generated from the catalogue and omits `needs: types` rules for hosts without a program; `be.configs.typed` is what the L2 pass loads.

### 2.2 The pre-flight command

The command is spelled `better-effect check` (decided, DL-49; before pass 4 this document used the working name `be` for the bin). The product name is still open, so the first word changes with it. It lives in `@better-effect/lint` as a bin, or in the repo as `scripts/check.ts` run by Node type stripping. Since DL-31 there is a CLI package, `@better-effect/cli`, with the commands `init`, `upgrade` and `eject`: `cli init` adds the lint preset to the user's linter, and `cli upgrade` runs this check as the loop condition of its harness polish loop (`phase3/migration-automatic.md` §8.5). Whether `check` becomes a fourth CLI command or stays a bin of `@better-effect/lint` is still open (Q-LT-07). One command, one exit code.

```
better-effect check            # all steps, includes build and artifact checks
better-effect check --fast     # steps 1-5 only (no build): for the edit loop
better-effect check --fix      # DL-165: step 1 mechanical fixes (Rslint/ESLint autofix and our generators; asks first unless --yes), step 2 the remaining findings in batches of 10 to a local agent CLI chosen at a prompt (claude, codex) or with --agent=<name>, commit after each batch, check again; no TTY or no agent: step 1 only, non-zero exit if findings remain
better-effect check --format=json     # one JSON object per finding (same fields as the text line)
better-effect check --docs     # docs mode (DL-64, PC-120): size of every Markdown doc that is published as a Google Doc; fails above 40 kB, warns above 30 kB of exported text
better-effect check --format=agent    # agent mode: the first CHECK_DEFAULTS.agentBatchSize (10) findings and the number left (section 2.3)
```

| Step | Tool | Command (run in parallel where noted) | Output used |
|---|---|---|---|
| 1 | tsc | `tsc --noEmit --pretty false` (parallel with 2, 3) | text lines `file(line,col): error TSxxxx: ...` |
| 2 | Rslint | `rslint --format jsonline` | one JSON object per finding |
| 3 | ESLint typed pass | `eslint --format json` with `be.configs.typed` only | JSON |
| 4 | whole-program | `be` internal: `no-duplicate-error-name`, `suggest-extract`, banned words, aliases, `package.json` effect scan; template drift: a user-owned recipe file that differs from the latest template is reported, never overwritten (DL-130) | internal findings |
| 5 | knip | `knip --reporter json` | JSON |
| 5a | jscpd | `jscpd --reporters json` on `src/**` and on the airlocks and policies modules (parallel with 1-5; part of `--fast`) | JSON; one finding `jscpd/duplicate` per copied block, with both locations |
| 6 | build | `rslib build` | (no findings; failure = one finding `build/failed`) |
| 7 | publint + dist scan | `publint --strict` per package; `be` internal scan of the built files: no top-level await and no `using` declaration left in the output (DL-37; `phase3/runtime-compat-matrix.md` CK-05), finding id `be/no-top-level-await` | JSON + internal findings |
| 8 | attw | `attw --pack --format json` per package | JSON |
| 9 | api-extractor | `api-extractor run` in report-diff mode | `.api.md` diff, plus step 4's alias/banned-word check on the report and the public-API doc-comment gate (our repository only, DL-137) |
| 10 | size-limit | `size-limit --json` | JSON |
| 11 | tests (only with `--full`) | `rstest run --coverage` | Markdown report |

Exit code 0 only if there are no findings of severity error and (in `strict`) no warnings. Steps 1-5a run in parallel; 6 gates 7-10, which then run in parallel.

Step 5a (new in pass 4; Q-LT-19 decided, DL-42, G8 EA-03). jscpd reports blocks of code that appear twice. The case the decision names is retry settings: an airlock says which errors are transient, and the one shared `policies` module says how to retry, so the same tries and backoff numbers typed into two airlocks are a finding. The fix text is: "Fix: move the repeated block into one named function or one entry of the `policies` module and import it." Proposed starting thresholds, both named defaults in `CHECK_DEFAULTS` (Q-LT-21): `duplicateMinTokens: 50` and `duplicateMinLines: 5` (jscpd's own defaults); tests and generated files are ignored. Severity: warning in `recommended`, error in `strict`.

### 2.3 Agent-readable output

QG-00 and the voice meta-rule: every message states what is wrong and how to fix it, in plain words. Format, one line per finding, no colours, no code frames, stable field order, greppable:

```
<severity> <rule> <file>:<line>:<col> <what is wrong> | fix: <how to fix>[ | autofix: better-effect check --fix]
```

Examples:

```
error @better-effect/no-floating-op src/pay.ts:12:3 result of use(...) is dropped, so its failure is lost | fix: put await in front of it | autofix: better-effect check --fix
error @typescript-eslint/no-floating-promises src/pay.ts:30:5 promise started and not awaited | fix: await it, return it, or hand it to group.spawn
error TS2345 src/pay.ts:44:18 argument type does not match parameter | fix: change the value or the declared type; do not use `as any`
error publint package.json exports "./dev" has no "types" condition | fix: add "types" first in that export block
error size-limit packages/core/dist/index.js 5.1 kB gzip, budget 4.5 kB | fix: remove the new import or raise the budget with a reason in size-limit config
```

Rules for the formatter (`scripts/be-check/format.ts`, erasable-syntax TS):

```ts reference
type Finding = {
  severity: "error" | "warn";
  rule: string;            // "@better-effect/no-floating-op", "TS2345", "publint", "size-limit"
  file: string;            // repo-relative; "package.json" for package checks
  line: number;            // 0 when not applicable
  col: number;
  what: string;            // one sentence, plain words
  fix: string;             // one sentence, imperative
  autofix: boolean;
};
```

- **Catalogue wins over the tool's own message.** For every rule (ours and borrowed) the catalogue holds `what` and `fix`. The formatter replaces the tool's message when the catalogue has an entry, and appends the tool's original message in `--json` as `detail`. This is the only way to give native Rslint rules agent-facing text, because their messages are compiled into the Go binary. Our own rules put the same text in `meta.messages`, so the editor shows the same sentence.
- **A rule without a catalogue entry fails the run** (`be/catalogue-missing`): the meta-rule says every rule has an ID and a named check, so an audit can walk the list row by row.
- **Sort order:** severity, then file, then line. Last line: `N errors, M warnings, K autofixable. Next: better-effect check --fix` (only when K > 0).
- **No wall of text:** at most 200 findings are printed, grouped by rule if more; the full list goes to `be-check.jsonl`.
- **Agent mode prints one batch (DL-49, G3 CC-10).** `better-effect check --format=agent` prints the first `CHECK_DEFAULTS.agentBatchSize` findings (10, a named and exported default, CC-15) in the sort order above, then one last line: `10 of 137 findings shown, 127 left. Fix these, commit, run again.` The order is stable, so two runs on the same tree show the same batch. The polish loop of `cli upgrade` works this way: fix a batch, commit, take the next batch (`phase3/migration-automatic.md` §8.5). The exit code does not depend on the mode. `--batch-size <n>` overrides the default. Agent mode is switched on by the flag only (Q-LT-22, DL-95; spelled `--format=agent` since DL-165). Output has one option, `--format=text|json|agent` (default `text`); `--json` is removed (Q40, DL-165).
- **Every rule has a fix message, and CI checks it (DL-49).** A rule of ours whose message has no "Fix:" part, or an empty one, fails the build with `be/fix-message-missing`. The test reads the catalogue and `meta.messages` of every rule in the plugin. Borrowed rules are covered by the catalogue entry that replaces their message (`be/catalogue-missing` above). The fix part must say what to type, not only what is wrong.
- **Same text in three places**, generated from the catalogue: lint messages, the `llms.txt`/agent-guide rule table (voice meta-rule: "written in the agent guide"), and the rule docs page. A test fails if any of the three drifts.
- **Disable comments need a reason.** `unicorn/no-abusive-eslint-disable` plus a check that every inline disable has `-- reason`. Without this, agents silence rules instead of fixing code.

### 2.4 Rule tests and the audit trail

- Each rule: `RuleTester` with a valid and an invalid case for every row of its "Flags" text (S-lint-06). `needs: types` rules run against a fixture program that imports the real `.d.ts` files.
- Run each syntax rule on both hosts: an ESLint `RuleTester` case and an Rslint CLI fixture (jsonline), so host drift shows up.
- Catalogue-as-data test: every rule has QG or guarantee, severity, needs, fix kind, agent message, engine; every preset member exists; every rename has an alias row.
- Fix-message test (DL-49): every agent message contains "Fix:" followed by a non-empty sentence; CI fails with `be/fix-message-missing` otherwise. The 67 rows of section 3 pass this check today (`recount-lint.mjs` counts rows whose message has no "Fix:").
- The public rules page of the website is generated from the same catalogue (DL-55, G3 CC-18), so the page, the agent guide and the lint messages cannot drift.
- The QG-10 audit table (guarantee to rule to test) is generated, not hand-written.

## 3. Full rule catalogue (merged)

All rule ids carry the `@better-effect/` prefix (omitted in the table). Columns: **QG / guarantee** = the quality goal or QG-10 guarantee (G1 typed errors, G2 typed deps, G3 cancellation, G4 cleanup, G5 structured concurrency, G6 no lost outcomes, G7 lazy and re-runnable); **Needs** = `syntax` (any host), `syntax-subset` (any host, reduced precision without types, no false positives), `types` (program required); **Fix** = `fix` (applied by `--fix`, safe on a whole tree), `suggestion` (editor only), `none`; **Engine** = L1 Rslint JS plugin, L2 ESLint + typescript-eslint, L3 also has a whole-program pass in `better-effect check`; **Preset** = `R` recommended (and so strict and migrate), `S` strict only, `M` migrate-from-effect only, `I` internal only (our own repository; never part of a preset users load). Severity is the default; `strict` raises warnings to errors.

Counts (recounted 30 Nov, pass 4, by `phase3/scripts-pass4/a4/recount-lint.mjs`): 31 carried (4 of them renamed) + 18 new + 2 proposed migration rules + 2 evening rules for user code + 2 evening rules for our repository only + 5 pass-4 rules + 2 voice-decision rules of 30 Nov afternoon (DL-68, DL-73) = **67**. Presets: recommended 55, strict 61, migrate-from-effect 59, internal 63 (section 5). Before pass 4: 55 rules; recommended 45, strict 51, migrate-from-effect 47, internal 53. Before the evening pass of 29 Nov: 51 rules; recommended 43, strict 49, migrate-from-effect 45. Dropped and not counted: 1 (`explicit-concurrency`, section 3.2b).

### 3.1 Carried from `phase2/api/lint.md` (31)

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 1 | `no-floating-op` | QG-10 G1 | error | syntax-subset | fix | The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost. Fix: put `await` (or `return`) in front of it. Since 1 Dec (late) it also flags `use(sub)` without `await` (error, D-37, DL-137) and an acquire or `resource` not passed to `use` (D-39 part, DL-140). | L1 | R |
| 2 | `forward-signal` (one name, DL-65) | QG-10 G3 | error | syntax-subset | suggestion | This call can be cancelled but the run signal is not passed, so cancelling will not stop it. Fix: add `{ signal }` to the call's options (options go last). | L1 | R |
| 3 | `no-nonexhaustive-switch` | QG-10 G1 | warn | syntax | fix | A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently. Fix: add `default: return x satisfies never;`. | L1 | R |
| 4 | `no-duplicate-error-name` | QG-10 G1 | error | syntax | none | Two failure classes carry the same `name` string, so they merge in `recover` and on the wire. Fix: rename one class; the `name` equals the class name. | L1 + L3 | R |
| 5 | `no-fail-without-return` | QG-10 G1 | error | syntax | fix | `fail(...)` is not returned, so the code below it still runs and the op may end ok. Fix: write `return fail(...)`. | L1 | R |
| 6 | `no-throw-in-op` (folds `no-throw-failure`, DL-122) | QG-10 G1 | error | syntax-subset | suggestion | A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it. Fix: `return fail(new X())` for an expected failure; for a branch that cannot happen call `unreachable()` (like Rust `panic!`). | L1 | R |
| 7 | `no-nested-run` | QG-10 G2 | error | syntax-subset | suggestion | `run(...)` inside an op starts a fresh call that loses the signal, clock and deps. Fix: call the sub-op with `await use(sub)`. (An inbound airlock module calls `run` on purpose: it is not an op body, so the rule does not fire there.) | L1 | R |
| 8 | `no-instanceof-failure` | QG-10 G1 | error | syntax-subset | fix | `instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy. Fix: compare `e.name === 'Name'`. | L1 | R |
| 9 | `no-name-class-mismatch` | QG-10 G1, QG-02 | error | syntax | fix | The class name and the string given to `NamedError` differ, so logs and `name` disagree. Fix: make the two equal. | L1 | R |
| 10 | `no-tag-on-data` | QG-11 | warn | types | none | A `_tag` union is used for plain data. Nothing of ours uses `_tag`: errors are told apart by `name` (DL-58). Fix: use a `kind` field for data unions. (Overlap with row 58 `no-underscore-tag`: Q-LT-23.) | L2 | S |
| 11 | `no-ignored-outcome` | QG-10 G6 | warn | syntax-subset | suggestion | The result of `run` or `settle` is unused or never branched on `kind`, so a failure, an abort or a defect is dropped (`run` never throws, DL-27). Fix: handle every `kind` (`if (r.kind !== 'ok') …`), pass the result on, or in a test call `expectOk(r)`. (Severity for `run` results: Q-LT-13.) | L1 | R |
| 12 | `no-swallowed-abort` (one name, DL-65) | QG-10 G3 | warn | syntax | suggestion | This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened. Fix: rethrow the abort, or move the recovery into `recover` or `orElse`. | L1 | R |
| 13 | `no-promise-all-of-ops` (one name, DL-65) | QG-10 G5 | error (DL-78) | syntax-subset | suggestion | `Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures. Fix: `await use(all([...]))` (or `allSettled`, `race`, `any`). | L1 | R |
| 14 | `no-ambient-clock` | QG-10 G2 | warn | syntax | suggestion | `Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests. Fix: use `now()`, `await sleep(ms)` or `random()` from the op context. | L1 | R |
| 15 | `no-undisposed-handle` (one name, DL-65) | QG-10 G4 | error | syntax | fix | A resource, lease or permit is bound with `const`, so it is never released. Fix: use `await using x = ...` (resource, lease) or `using x = ...` (permit). | L1 | R |
| 16 | `no-suspicious-duration` (D-21 decided, DL-111: durations are ms numbers only) | QG-14 | warn | syntax | suggestion | A number under 50 is passed as milliseconds, which is almost always seconds. Fix: write the value in ms, e.g. `30_000`. | L1 | R |
| 17 | `no-escaping-lease-value` (⚑ DL-110: leases hand back the resource itself, there is no `.value` on a lease any more; what this rule checks now is open, Q-LT-33) | QG-10 G4 | warn | syntax | none | A leased value is stored or returned past the lease block, so it may be disposed when used. Fix: keep every use inside the lease block. | L1 | R |
| 18 | `no-unannotated-factory` | QG-10 G2 | error | syntax | suggestion | A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain. Fix: add `satisfies Factories<AppDeps>` to the map. | L1 | R |
| 19 | `no-result-in-factory` | QG-10 G2 | error | syntax-subset | none | A `wire` factory returns a run result or an op, which would be stored as the dependency. Fix: report a failed build the way the `wire` spec says. (Re-point pending: the old fix text "throw for a failed build, a startup defect" no longer holds, because build failures are typed since DL-32; the new fix text follows the `wire` API spec, Q-LT-14.) | L1 | R |
| 20 | `no-handle-in-op-body` | QG-10 G7 | warn | syntax | none | `memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache. Fix: create it once in a `wire` factory or at module level. | L1 | R |
| 21 | `no-retry-if` | QG-12 | error | types | fix | retryIf is the name from other libraries; here the option is retryOnError. Type-aware (owner Q87, 2 Dec, #326): the rule uses the TypeScript checker; it reports, and fixes retryIf to retryOnError, only when the predicate's parameter type is assignable to the op's error type and not to its success value type; it stays silent when the checker cannot prove the channel (value and error are the same class, or the types are any or unknown). No syntax-only heuristic. Runs only in the type-aware ESLint path, not in oxlint. | L2 | R |
| 22 | `no-unfiltered-retry` | QG-10 G1 | warn | syntax | none | `retry` without `retryOnError` retries permanent failures such as `NotFound`. Fix: add `retryOnError` with the names of the transient errors. | L1 | R |
| 23 | `no-unbounded-repeat` | QG-10 G3 | warn | syntax | none | `repeat` has no `times` and no `until`, so only the signal can end it. Fix: add a bound, or run it with a signal. | L1 | R |
| 24 | `no-unbounded-capacity` | QG-10 G5 | warn | syntax | none | `Infinity` capacity on a channel, topic or semaphore hides a memory risk. Fix: write a number, or justify `Infinity` in a comment. | L1 | S |
| 25 | `no-use-in-stream-callback` | QG-10 G3 | warn | syntax | fix | `use(...)` inside a stream element callback ties the element to the body and loses the per-element signal. Fix: return the op instead of calling `use`. | L1 | R |
| 26 | `no-throwing-parse` | QG-10 G1 | warn | syntax | suggestion | `z.parse` throws, so bad input becomes a defect. Fix: `await use(decode(schema)(input))` to get a typed `ParseError`. | L1 | R |
| 27 | `no-leaked-secret` | QG-10 (S-config) | error | syntax-subset | none | `reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret. Fix: call `reveal` only at the last step, at the boundary that needs the raw value. | L1 | R |
| 28 | `no-unlisted-secret` | QG-10 (S-config) | warn | syntax | suggestion | A secret is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it. Fix: add the path to `config(..., { secrets })`. | L1 | S |
| 29 | `no-dynamic-span-name` | QG-02 | warn | syntax | none | A span name is built at run time, so cardinality explodes in the tracing backend. Fix: use a literal name and put ids in `attributes`. | L1 | S |
| 30 | `no-unmapped-failure` | QG-10 G1 | error | types | none | `failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check. Fix: remove the cast and add the missing tag entry. (Since DL-05 the map lives in user-owned recipe code, the HTTP and RPC route recipes; how the rule recognises it there is open, Q-P3-15.) | L2 | R |
| 31 | `no-leaky-failure-body` | QG-10 (S-http) | warn | types | none | A numeric status shorthand sends every field of a failure that has a sensitive field (`cause`, `stack`, `sql`, `token`). Fix: write a mapper that picks the public fields. (Applies to the HTTP route recipes R-12 and R-13 since DL-05; same recognition question, Q-P3-15.) | L2 | S |

### 3.2 New from the voice decisions (18) and proposed migration rules (2)

Severities marked (voice) are stated in the voice decisions; the others are my proposals (Q-LT-05).

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 32 | `no-ambient-deps` | QG-10 G2 | warn (voice) | syntax-subset | none | An op reads a global or module-level singleton (a client, config, logger) instead of its `deps`, so the compiler cannot see the dependency. Fix: add it to the app's `deps.ts` (DL-124) and to the op's declared deps and read it from `deps`. | L1 | R |
| 33 | `no-orphan-promise` | QG-10 G3 | error (voice) | types | none | A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count). Fix: `await` it, or `group.spawn(...)` it so the scope waits for it. | L2 | R |
| 34 | `bound-hard-deadlines` | QG-10 G3 | error | syntax | suggestion | A hard-deadline edge (a Lambda or Workers handler, the shutdown of the process-main recipe) opens a scope without a bounded wait, so third-party code that ignores the signal can hang it. Fix: pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does. (Since DL-05 these edges are the inbound recipes R-15, R-16 and R-17 in user code. **DL-78:** each of these inbound airlocks marks its handler; the rule checks only scopes under that marker. Severity error, DL-78.) | L1 | R |
| 35 | `no-manual-release` | QG-10 G4 | warn (voice) | syntax | suggestion | `release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped. Fix: declare it with `using` or `await using` and let the scope release it. | L1 | R |
| 36 | `no-floating-spawn` | QG-10 G5 | error | syntax-subset | none | `group.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it. Fix: spawn only inside the `scope` callback; keep `s` local. (Exact meaning: Q-LT-03.) | L1 | R |
| 37 | `no-detached-work` | QG-10 G5 | error | syntax-subset | none | Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it. Fix: hand detached work to `waitUntil(op)` on the op context (DL-102); it is owned by the app scope and gets a shutdown deadline. | L1 | R |
| 38 | `check-signal-in-loops` | QG-10 G5 | warn | syntax | suggestion | A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it. Fix: if this loop can run long, add `signal.throwIfAborted()` or `await yieldNow()`. (Warning, DL-78; renamed from `loop-checks-signal`.) | L1 | R |
| 39 | `no-generic-error` (new, DL-122; row number reused: `no-empty-catch` was dropped by DL-85, see §4.2) | QG-10 G1 | error | syntax | suggestion | A bare `new Error(…)` in app code has no name to recover by and no typed fields. Fix: declare a named class, `class X extends NamedError('X')<{ … }> {}`, and `fail(new X(…))`; platform `TypeError` / `AggregateError` stay allowed. Tests are exempt. | L1 | R |
| 40 | `no-catch-all-in-op` | QG-10 G6 | error (voice) | syntax-subset | suggestion | A bare `catch` turns every error, including defects, into a typed failure. Fix: use `recover` and list the error names you handle; let defects pass through. | L1 | R |
| 41 | `no-shared-op-state` | QG-10 G7 | error (DL-78) | syntax-subset | none | An op writes to module-level or closure-captured mutable state, so a retry or memo re-run sees half-finished state. Fix: keep state inside the op body, or put it in a handle created in a `wire` factory. | L1 | R |
| 42 | `name-your-ops` | QG-02 | error (voice, DL-50) | syntax | suggestion | An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is. Fix: name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => …)`. Use `traced('name', x)` only for an extra span. | L1 | R |
| 43 | `no-generator-ops` | QG-11 | error (voice) | syntax | none | An op body is a generator (`function*`, `yield*`). Op bodies are plain async functions. Fix: rewrite as `async` with `await use(...)`. | L1 | R |
| 44 | `no-pipe-chains` | QG-11 | error (voice) | syntax-subset | none | A `pipe(...)` or `flow(...)` chain is used to build an op. Fix: write the steps as named `const`s and plain `await` calls. | L1 | R |
| 45 | `max-wrapper-depth` (option 2) | QG-11 | error (voice) | syntax-subset | suggestion | Wrappers are nested deeper than 2 (for example `retry(timeout(cached(op)))`). Fix: name the inner step as a constant, then wrap that constant. | L1 | R |
| 46 | `suggest-extract` | QG-11 | warn (voice) | syntax-subset | none | The same wrapper or policy combination, or the same raw library call, appears several times. Fix: move the combination into a named policy in the shared `policies` module (DL-42), or create an airlock for the library: copy the recipe for that library from the agent guide into the airlocks folder or workspace library (DL-43). | L1 + L3 | S |
| 47 | `no-platform-duplicate` | QG-11, QG-14 | error | syntax-subset | fix (known pairs) | Our helper or a hand-written version is used where the platform has one (`structuredClone`, `AbortSignal.timeout`, `AbortSignal.any`, a hand-written settle-once promise holder where `Promise.withResolvers()` exists). Fix: use the platform function. (This rule is the lint side of Native first, DL-34.) | L1 | R |
| 48 | `no-unsafe-transient` (by import, DL-84: a transaction-level airlock is a call of `transaction` / `withTransaction` imported from `@better-effect/sql-*`) | QG-10 G7 | error (voice, DL-54) | syntax-subset | none | The airlock's `transient` list names an error class that does not carry the `transient` flag, or it names a deadlock or serialization error on an airlock that wraps one SQL statement. A retry there could repeat a side effect, or repeat one statement of a transaction that is already lost. Fix: list only classes declared with the `transient` flag (the ready classifier recipes mark theirs); retry a deadlock by listing it on the airlock that wraps the whole transaction; or remove the entry. (Decided by DL-54: Q-P3-09 and Q-P3-19 are closed. In the core spec draft the flag is an instance field, `readonly transient = true as const`; how the rule tells a statement from a transaction is Q-LT-24.) | L1 | R |
| 49 | `no-raw-throwing-call` | QG-10 G1 | warn | syntax-subset | none | A third-party call inside an op does not go through an airlock, so its errors arrive untyped. Fix: wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))` (DL-29). | L1 | R (M: error) |
| 50 | `no-effect-import` (proposed) | QG-03 | error | syntax | none | This file still imports Effect (`effect`, `@effect/*`). Fix: run `be upgrade` (`@better-effect/cli`, DL-31), or rewrite it with the Effect to better-effect table in the agent guide. | L1 | M |
| 51 | `no-effect-construct` (proposed) | QG-03 | error | syntax-subset | none | Effect-style code remains (`Effect.gen`, `yield*` in an op, `Layer`, `Context.Tag`, `Effect.runPromise`, `pipe(Effect...)`). Fix: replace it with the matching better-effect function listed in the migration report. | L1 | M |

Notes on specific rows:

- Row 42 is an error since DL-50. The name is the first argument of `op<Spec>(…)`, so the rule only has to see that it is there and is a string literal (a computed name is flagged too: it cannot be searched for). In migrated code the codemod supplies the name (`phase3/migration-automatic.md` SP-15), so the rule does not block the migration.
- Row 48 has two checks since DL-54. (1) Every class in a `transient` list is declared with the `transient` flag. The rule resolves the class in the same file or through an import of a module under the airlocks location; a class it cannot resolve without types is not reported (S-lint-04), and the type of `airlock` rejects an unflagged class anyway (G8 EA-11). (2) An airlock that wraps a single statement must not list a class whose name is `Deadlock` or `SerializationFailure` (the names of the SQL classifier recipes R-01 to R-03); only the airlock around `transaction(…)` may. How the rule tells "statement" from "transaction" in copied recipe code is part of Q-LT-24.
- Row 12 absorbs the "empty catch around a sub-op" part of the old `no-swallowed-abort` into row 39 (`no-empty`). Row 12 keeps the abort-specific cases: a catch that handles an abort and continues, an ignored `aborted` outcome, a `.catch(() => {})` on work tied to the run signal.
- Row 13 widens the old `no-promise-all-of-ops`: it now flags the four `Promise` combinators anywhere inside an op body, not only over op calls; the suggestion fires only when the elements are recognisably ops.
- Row 33 complements `@typescript-eslint/no-floating-promises` (row 1 of section 4.1): that rule accepts `void p` and `.catch(...)`; ours does not, inside ops.
- Row 15 is complemented by `unicorn/prefer-dispose` (manual `try/finally` disposal) and row 17 by `unicorn/no-using-resource-escape`.
- Rows 50 and 51 are not in the user's list: the voice decision asks for a `migrate-from-effect` preset "with exact agent fix instructions; done = zero findings", and a preset needs rules to enable. Q-LT-06.
- Not lint rules, by design: erasable-syntax-only (enums, namespaces, parameter properties) is enforced by `tsc` with `erasableSyntaxOnly` (the compiler is the check), plus `no-namespace` from section 4.1 as an editor hint.

### 3.2a New from the evening review (4): DL-28, DL-33, DL-36, DL-37

Rows 52 and 53 are for user code. Rows 54 and 55 are for our own repository only (preset `I`): they check how we build the packages, not how users write ops.

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 52 | `explicit-scope-exit` | QG-10 G5, QG-15 (DV-05) | error (voice, DL-28) | syntax | suggestion (both values offered) | This `scope` call does not state `onExit`, so a reader has to know the default. Fix: add `{ onExit: 'abort' }` as the last argument (children still running when the body returns are aborted, then awaited; this is the default) or `{ onExit: 'join' }` (the scope waits for them). | L1 | R |
| 53 | `no-instant-network-retry` | CC-06, QG-15 (DV-16), R1 RISK-16 | warn (voice, DL-33) | syntax-subset | suggestion | `retry` wraps a network call and has no `delay` and no `policy`, so the tries follow each other with no wait and can hammer the service. Fix: add `delay: <ms>` or `policy: exponential({ base, factor, max })`. A `Retry-After` hint is honoured either way. | L1 | R |
| 54 | `core-mcwa-only` | C-03, DL-36 (matrix CK-01) | error | syntax | none | Core source uses a global or module that is not on the WinterTC Minimum Common Web API allow-list (for example `process`, `Buffer`, `setImmediate`, a `node:` import). Fix: use the listed web API, or move the code out of core into another package or a recipe. | L1 | I |
| 55 | `no-top-level-await` | C-06, DL-37 (matrix G-11, CK-05) | error | syntax | none | `await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later. Fix: move the work into a function that the caller awaits. | L1 + dist scan | I |

Notes on these rows:

- Row 52 has no autofix on purpose. The rule exists so that the author picks a value (DL-28: "every scope states `onExit`"); a fix that writes the default would hide the choice. `cli upgrade` writes `onExit: 'abort'` for migrated code, because that is the behaviour the old code had (`phase3/effect-deviations.md` DV-05).
- Row 53 is `syntax-subset`: it fires only when the retried op is recognisably a network call (a `fetch` call in the retried body, or a call that goes through a module under `airlocks/`). Without types it stays silent on anything else, so it gives no false positives (S-lint-04). Its precision is spike S6.
- Row 54 reads its allow-list from a data file generated from the Minimum Common Web API index (`phase3/runtime-compat-matrix.md` CK-01). It applies to `packages/core/src` only. Language features (`using`) are not its subject: they are covered by the runtime matrix and the build (DL-36, DL-37).
- Row 55 checks source files of the packages we publish; the dist scan in step 7 of `better-effect check` is the authority, because a bundler can introduce top-level await. User applications may use top-level await: this rule is never in a user preset. Own rule or a `no-restricted-syntax` selector, and its scope: Q-LT-18.

### 3.2b Parity re-check rules (Q-P3-23, decided 30 Nov by DL-59): one dropped, one accepted

Both rules were proposals in `phase3/effect-deviations.md` (DV-10, DV-11) while the defaults they guard were open. DL-59 decided both defaults. The table keeps the two proposal rows so that the audit trail is complete; neither P-row is counted.

- **P1 `explicit-concurrency` is dropped.** `all` runs its elements in parallel by default, like `Promise.all`, and `concurrency` is optional (DL-59). A rule that demands the option would contradict the decision. The migration writes `concurrency: 1` wherever Effect ran one after another (DV-10, DL-56); that is the codemod's job, checked by a fixture test, not a lint rule.
- **P2 `race-semantics` is accepted** as row 60 (section 3.2c), in the `migrate-from-effect` preset only, as DV-11 says. Both `race` (first to settle) and `any` (first success) exist; the rule guards code that came from Effect, where `race` meant first success.

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (draft) | Engine | Preset (if accepted) | Status |
|---|---|---|---|---|---|---|---|---|---|
| P1 | `explicit-concurrency` | QG-15 (DV-10) | warn (proposed) | syntax | suggestion | `all` is called without `concurrency`, so a reader has to know the default. Fix: state it, for example `{ concurrency: 1 }` or `{ concurrency: 'unbounded' }`. | L1 | R | DROPPED 30 Nov (DL-59: parallel is the default; nothing to state). Was: OPEN, depends on the `all` default, Q-P3-23 item 1 (D-61) |
| P2 | `race-semantics` | QG-15 (DV-11) | warn (proposed) | syntax-subset | none | `race` here means the first to settle; in code that came from Effect it meant the first to succeed. Fix: use `any` for the first success; keep `race` only where the first to settle is meant. | L1 | M | ACCEPTED 30 Nov (DL-59) as row 60. Was: OPEN, depends on the meaning or name of `race`, Q-P3-23 item 2 (D-04) |

### 3.2c New in pass 4 (5): DL-47, DL-58, DL-59, DL-62, G8 EA-07

Severities marked (proposed) are not stated by a decision (Q-LT-25).

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 56 | `no-conflicting-dep-names` (was `consistent-dep-names`, DL-95) | QG-10 G2, G3 CC-03 (DL-47), G8 EA-08 | error (DL-95) | types | none | The dep name `db` is declared with one type in this op and with a different type in another op (both places are printed), so one `wire` map cannot serve both and a reader cannot trust the name. Fix: give the two deps different names, or make both ops declare the same type. | L3 | R |
| 57 | `unwrap-at-edges` | QG-10 G1, QG-11 (DL-62, DV-36) | error (voice, DL-62) | syntax-subset | suggestion | `unwrap(...)` is called inside an op body. It throws the failure, and a throw inside an op is a defect, so the typed failure is lost. Fix: inside an op write `await use(sub)`; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a TanStack Query fetch function, a script's main function, a test. | L1 | R |
| 58 | `no-underscore-tag` | QG-12, QG-14 (DL-58, PC-118, DV-35) | error (proposed) | error (DL-95)  | fix (known shapes) | A `_tag` field is declared on an error class or read from an error. Errors here are told apart by the platform `name` field. Fix: declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`. | L1 | R |
| 59 | `no-unused-deps` | QG-10 G2 (G8 EA-07 interface segregation) | warn (proposed) | warn; strict: error (DL-95)  | suggestion | The op's spec declares a dep that its body never reads, so every caller has to provide something the op does not use. Fix: remove the dep from the spec, or read it from `deps`. | L1 | R |
| 60 | `race-semantics` (was proposal P2) | QG-15 (DV-11, DL-59) | warn | syntax-subset | none | `race` here means the first to settle, as in `Promise.race`. In code that came from Effect it meant the first to succeed. Fix: use `any` for the first success; keep `race` only where the first to settle is meant, and say so in a comment on that line. | L1 | M |

Notes on these rows:

- Row 56 is whole-program and typed, so it runs only in L3 (`better-effect check` step 4). It builds one table: dep name → the set of declared types, over every op spec in the program, and reports a name with more than one type. Two apps in a monorepo may each own a `db` of a different type on purpose; the table is therefore kept per package (`package.json` boundary), which is my reading of DL-47 (Q-LT-26). G8 EA-08 cites the rule as a check of dependency inversion.
- Row 57: "inside an op" is syntax: a call of `unwrap` lexically inside the function given to `op<Spec>('name')(…)`. A helper that calls `unwrap` and is itself called from an op escapes the rule (a rule is a net, item 11 of section 8). The suggestion offers `await use(…)` only when the argument is `await run(x, …)`, which is also what row 7 `no-nested-run` flags.
- Row 58: the autofix covers three known shapes: `e._tag === '…'` on a value the rule sees coming from `recover`, `settle` or a `kind: 'failure'` branch; `switch (e._tag)` on the same; a `readonly _tag = '…'` member of a class that extends `Error` or `NamedError(…)`. A `_tag` on plain data is row 10's subject. `migrate-from-effect` has the rule through `recommended`; the codemod does the rename itself (`phase3/migration-automatic.md` SP-16), so the rule finds what the codemod could not resolve.
- Row 59 reads the spec's dep names and looks for `deps.<name>`, a destructured `{ name }` of `deps`, or `deps` passed on whole (then the rule stays silent: it cannot know what the callee reads). The compiler already rejects reading a dep that is not declared; this rule is the other direction.
- Row 60: the rule fires only in files the migration touched, or in any file while the `migrate-from-effect` preset is on. The codemod maps Effect's `race` to `any` (DV-11), so after a migration a remaining `race` call was written by a person or by the polish loop; the rule asks that it be a deliberate choice.

### 3.2d New from the voice decisions of 30 Nov afternoon (3): DL-68, DL-73, DL-81

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 61 | `no-traced-single-op` | QG-02, QG-11 (DL-68, CC-07) | warn (proposed) | warn (DL-95)  | fix | `traced` wraps one named op, which already makes its own span, so the trace shows the same work twice. Fix: remove traced; the op name already gives you a span. | L1 | R |
| 62 | `no-mixed-breakers` | QG-11, QG-15 (DL-73) | error (proposed) | error (DL-95)  | none | This project uses the circuit breaker from `@better-effect/schedule` and also a breaker from another library, so two breakers can trip on the same calls with different rules. Fix: pick one; the default is ours (`@better-effect/schedule`); keep a library breaker only for a shared store or dashboard, and remove ours from those calls. | L3 | R |
| 63 | `no-mixed-rate-limiters` (DL-88) | QG-11, QG-15 (DL-81, DL-88) | error | syntax | none | This project uses the rate limiter from `@better-effect/schedule` and also a limiter from another library, so the same calls can be limited twice with different rules. Fix: use ours (`@better-effect/schedule`); for limits shared across processes give ours the Redis store from the Redis recipe package instead of adding a second limiter. | L3 | R |

Notes on these rows:

- Row 61 fires when the argument of `traced(name, x)` is a single call of an op defined with `op<Spec>('name')(…)` (DL-50). It fires when `x` is a core `op('name')(body)` written inline or a same-file const, whatever the body does, including a body that calls several ops (DL-232). It stays silent for a group (`all`, `scope`, `retry`, `timeout`), for an imported op and when `traced` gets options. The fix removes the `traced` wrapper. Same-file factories whose every return path is a single core op get a suggestion without autofix (DL-232 follow-up).
- Row 62 is a whole-program check (imports from `@better-effect/schedule`'s breaker and from a known list of breaker libraries in the same program), so it runs in L3. The library list is the known breaker libraries on npm (for example `cockatiel`, `opossum`); since DL-82 no library is recommended, so any of them next to ours is a finding. Row 63 works the same way for rate-limiter libraries (added 30 Nov late afternoon, DL-81; name, row and severity proposed, Q-LT-32).
- Severities of rows 61, 62 and 63 were decided 1 Dec (DL-95, DL-88).

### 3.2e New from the voice decisions of 1 Dec (4): DL-104, DL-121, DL-122

| # | Rule | QG / guarantee | Severity | Needs | Fix | Agent-facing message (what is wrong. Fix: how) | Engine | Preset |
|---|---|---|---|---|---|---|---|---|
| 64 | `no-raw-library-call` | QG-10 G1, G2 (DL-122) | warn; strict: error | syntax-subset | none | Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed. Fix: wrap it in an airlock (`airlocks/<lib>.ts`) so errors are typed and the signal is passed; reuse an existing airlock. Sync helpers without I/O are skipped. | L1 | R (also `adopt`) |
| 65 | `no-magic-option-values` | QG-11, CC-15 (DL-122, DL-124, DL-164) | warn | syntax | none | A raw number is passed in an options object of one of our functions, or as the `timeout` argument, so nobody can find or tune it. Fix: per-environment values go in `config.ts`; fixed ones become a named constant next to the use (or `domain/constants.ts`); retry numbers live in `airlocks/policies.ts`. 0 and 1 are allowed. Test files are skipped. | L1 | I (internal only, DL-164) |
| 66 | `no-zod-classic-in-mini` | QG-11 (DL-104) | error (proposed; Q-LT-35) | syntax | fix | A `zod/mini` project calls a classic `zod` method chain (`.min()`, `.optional()`, …) or imports `zod` next to `zod/mini`, so the bundle carries both. Fix: use the `zod/mini` function form, e.g. `z.optional(z.string().check(z.minLength(1)))`; the agent guide has a cheat sheet. | L1 | R (proposed) |
| 67 | `no-legacy-wire-tag` | QG-15 (DL-121, DL-96) | warn | syntax | none | A migrated app still maps errors to `_tag` on the wire (marked `@deprecated`, kept for Effect behaviour). Fix: when every client reads `name`, remove the mapping; until then keep it. Removing it is the team's choice. | L1 | M |

Notes on these rows:

- Row 6 now carries `no-throw-in-op` (DL-122), which folds in the old `no-throw-failure`; `unreachable()` is a core export for branches that cannot happen.
- Row 39 reuses its number for `no-generic-error` (DL-122). The old row 39, `no-empty-catch`, was dropped by DL-85: ESLint core `no-empty` is borrowed with our fix note (§4.2); `no-swallowed-abort` (row 12) stays ours.
- Row 67 is the example the decision names (DL-121). The other compat pieces the migration writes (`concurrency: 1`, `retry: false`, `retryFailedBuild: false`, `algorithm: "fixed-window"`, the `_tag` ↔ `kind` codecs) also need a migrate-preset warning; whether that is one rule per piece or one rule for every `@deprecated` Effect-legacy marker is open (Q-LT-34).
- Row 64 is also a member of the new `adopt` preset (DL-120, §5). Row 65 runs only in our own repository (preset letter I) and in no user preset, `adopt` included (DL-164, 2 Dec).

### 3.3 Rename table (one name each; decided 30 Nov, DL-65 and DL-78)

Convention (DL-65, Q-P3-04 closed): bans start with `no-` and name the bug; "do this" rules are plain verb phrases; no `require-` prefix.

| Old names (`lint.md` / voice / earlier plan) | Name now | Why |
|---|---|---|
| `no-dropped-signal` (`lint.md`), `forward-signal` (voice, G2) | `forward-signal` | A "do this" rule: a verb phrase that says the fix (DL-65) |
| `no-undisposed-handle` (`lint.md`), `require-using` (voice) | `no-undisposed-handle` | A ban that names the bug; no `require-` prefix (DL-65) |
| `no-promise-all-of-ops` (`lint.md`), `no-promise-all-in-op` (voice) | `no-promise-all-of-ops` | User pick (DL-65) |
| `no-swallowed-abort` (`lint.md`), `no-signal-swallow` (earlier plan, row 12) | `no-swallowed-abort` | User pick (DL-65). Applied to row 12, the abort-specific rule. The generic empty-catch rule (old row 39) was dropped for ESLint `no-empty` (DL-85) |
| `require-abandon-after` (voice, DL-17) | `bound-hard-deadlines` | Verb phrase (DL-78; part 1 proposed `bound-abandon-after`, part 3 decided this name) |
| `loop-checks-signal` (voice, DL-19) | `check-signal-in-loops` | Verb phrase (DL-78) |
| `unique-tag` | `no-duplicate-error-name` | Errors are told apart by `name` (DL-58); decided 1 Dec (DL-95, Q-LT-23) |
| `no-nonexhaustive-tag-switch` | `no-nonexhaustive-switch` | Decided 1 Dec (DL-95, Q-LT-23) |
| `no-tag-class-mismatch` | `no-name-class-mismatch` | Decided 1 Dec (DL-95, Q-LT-23); `no-tag-on-data` keeps its name |
| `consistent-dep-names` | `no-conflicting-dep-names` | A ban that names the bug (DL-65); decided 1 Dec (DL-95, Q-LT-25), per package (Q-LT-26) |
| `airlock-transient-safe` | `no-unsafe-transient` | Decided 1 Dec (DL-95, Q-LT-31); `max-wrapper-depth` keeps its name (ESLint `max-*` family) |
| `no-throw-failure` | `no-throw-in-op` (folded in) | Decided 1 Dec (DL-122) |
| `no-empty-catch` | dropped; ESLint core `no-empty` borrowed | Decided 1 Dec (DL-85, Q-P3-48) |

No alias ships in the plugin: `lint.md` is a draft and nothing has been released, so the old names exist only in this table and in old docs. If a release ever ships first, add `meta.deprecated.replacedBy` entries.

Naming convention (history; superseded by DL-65 above): `lint.md` decided "`@better-effect/no-…`, with one exception (`no-duplicate-error-name`)". The voice names (`forward-signal`, `no-undisposed-handle`, `bound-hard-deadlines`, `check-signal-in-loops`, `name-your-ops`, `max-wrapper-depth`, `suggest-extract`, `no-unsafe-transient`) break that. I followed the voice names and propose the ESLint convention (`no-*`, `require-*`, `max-*`, `prefer-*`, plus a verb phrase when that reads better). Q-LT-01.

### 3.4 Checks that are not ESLint rules (repo-internal, from the voice decisions)

Each gets an ID in the audit list; the check column is the named check the meta-rule asks for.

| Check | QG | Named check | Where |
|---|---|---|---|
| Banned FP/Scala word list with reviewed exception list (e.g. `flatMap`) | QG-12 | API check on the API-extractor report | L3 |
| Banned word "adapter" in our API, our docs and the agent guide (DL-51, G3 CC-08). Allowed: the pattern name "ports and adapters" where airlocks are explained (G8 EA-10); the names of third-party packages; users' own code | QG-12, QG-14 | Banned-word check on the API-extractor report, the docs sources and the agent guide; finding id `be/banned-word`; fix text: "say airlock (inbound or outbound) or recipe" | L3 |
| Doc size: every doc published to Drive as a Google Doc stays at or under 40 kB of exported text (target 30 kB); long lists live in appendix docs (DL-64, PC-120) | QG-00 | `check-doc-size.mjs` (estimate = local bytes × 1.07, the measured export overhead); later `better-effect check --docs` | L3 (our repo); docs mode for users' docs is open (Q-P3-45) |
| `onExit` appears only as an option of `scope`; the callback of the process-main recipe is `onShutdown` (DL-55, PC-119: one name, one meaning) | QG-14 | Banned-word check with a context rule: `onExit` is accepted only in the options type of `scope` and in calls of `scope`; anywhere else in the API report, the recipes and the docs it is a finding | L3 |
| No `_tag` in our API, docs or recipes; errors carry a literal `name` (DL-58, PC-118) | QG-12, QG-14 | Banned-word check on the API report + lint `no-underscore-tag` (row 58) + type test: `NamedError('X')` sets `name: 'X'` | L3 + L1 + step 1 |
| Every lint rule has a fix message (DL-49) | QG-00, meta-rule | Catalogue test, finding id `be/fix-message-missing` (section 2.4) | Rstest, CI |
| Every public API we ship has a doc comment; a missing one fails the build (our repository only; user code has no doc-comment rule in any preset, `adopt` included; the docs mention `eslint-plugin-jsdoc`; the migration carries existing comments over unchanged) (D-37, DL-137) | QG-00, QG-11 | public-API doc-comment gate in the API check on the API-extractor report; G6 QS-54 | L3 |
| Quick-fix: a `fail(new X({...}))` whose class `X` does not exist generates the `NamedError` class in the same file where it is used, fields inferred from the call (D-37, DL-137; same file and `check --fix` design by DL-165) | QG-00, QG-11 | mechanical step 1 of `better-effect check --fix` (DL-165); the editor action is decided later; fixture test with the expected generated file | L1 |
| No copied blocks inside a package; retry settings live once, in the `policies` module (G8 EA-03, DL-42) | QG-11 | jscpd in `better-effect check` (step 5a, Q-LT-19 decided) | step 5a |
| Function complexity and module size stay small (G8 EA-01 KISS, EA-04 single responsibility) | QG-11 | borrowed limits of section 4.2: `complexity`, `max-lines` (400), `max-lines-per-function` | L1 |
| Retrying a call that can time out and is not marked `idempotent` does not compile (DL-48, G8 EA-11; the exact rule is in the core spec) | QG-10 | type test (`@ts-expect-error` fixture); the compiler is the check, there is no lint rule | step 1 |
| A missing platform feature fails on first use with a message that names `@better-effect/core/shim` (DL-62) | QG-03 | behaviour test on a runtime without `AbortController` (matrix G-12) | Rstest |
| No aliases, no data-first/data-last pairs, no duplicate exports | QG-11 | API check | L3 |
| Options last, `signal` in options, no abbreviations except `ms`, `op`, `deps`, `db` (DL-58 C2; initialisms such as URL and HTTP do not count), bare-noun factories (C1), timestamps as epoch-millisecond numbers (C3), nouns for things and verbs for actions | QG-14 | API check + API-review checklist | L3 + manual |
| Our source bans `eval`, `new Function`, generated code | QG-02 | core `no-eval`, `no-new-func`, `@typescript-eslint/no-implied-eval` | L1 |
| Source maps shipped, library not minified, package fields correct | QG-02 | publint `--strict` on the tarball | step 7 |
| Body runs only when the op runs, not when created | QG-02 | unit test (no CI debugger test, user decision) | Rstest |
| Crash 3 ops deep shows 3 user frames and at most 2 library frames | QG-02 | unit test | Rstest |
| Zero cost when tracing is off; dev-only `liveOps()` stripped from production | QG-02, QG-08 | tinybench benchmark; size-limit on the production export | steps 10 and benchmarks |
| `run` returns a plain Promise that resolves to one of four kinds (ok, failure, defect, aborted) and never rejects (DL-27) | QG-03 | type test (`tsc`) + behaviour test | step 1, Rstest |
| No runner export other than `run`; no `runOrThrow`, `fromPromise` or `deferred` export (DL-27, DL-29, DL-34; DV-01) | QG-11, QG-15 | API check on the API-extractor report (removed-export list) | L3 |
| Core uses only web APIs of the WinterTC Minimum Common Web API (C-03, DL-36) | QG-03, QG-08 | lint `core-mcwa-only` (row 54) + the WinterTC test-suite subset (matrix CK-02) | L1 + Rstest |
| No top-level await in any published package (C-06, DL-37) | QG-03 | lint `no-top-level-await` (row 55) + dist scan (matrix CK-05) | L1 + step 7 |
| Native-first check for every new export (DL-34, PT-31): platform built-in, then a proven library through an airlock or recipe, own code last | QG-11, QG-14 | API-review checklist + lint `no-platform-duplicate` | manual + L1 |
| Size budget per subpath of `@better-effect/kit` (DL-30) | QG-08 | size-limit per subpath export; publint | steps 7, 10 |
| `effect` or `@effect/*` in `package.json` or lockfile | QG-03 | `better-effect check` scan, finding id `be/no-effect-dependency` | L3 |
| Every lint rule appears in `llms.txt` and the agent guide | QG-00, meta-rule | catalogue-vs-guide drift test | Rstest |
| **Test ids (DL-69):** each test names the rule id it proves in its title (`test('… [B-core-conc-012]', …)`); no stored test map; the map is built on every run; a rule with no test, or a test naming an unknown rule, fails | QG-13, QG-16 | `better-effect check` step (finding ids `be/rule-without-test`, `be/unknown-rule-in-test`); in this repository `phase2/scripts/consistency/check-test-ids.mjs`, part of `check-all` | L3, CI |
| **Tested reuse (DL-75, QG-16 Must):** every `@better-effect/*` package, recipe package and recipe we publish has tests; rules tested against the error-code table without external services; the binding tested against each supported real library version; untested items do not ship | QG-16 | `better-effect check --release` finding `be/untested-package` (built from the test map of DL-69) + the release workflow; the weekly Renovate pin bump runs the binding tests (CC-16) | L3, CI |
| **"adapter" in every current doc (DL-72, extends DL-51):** the ban covers D1, VOICE-DECISIONS, handoffs, planning docs, ledgers and history, not only the API and docs; allowed: third-party product names on an allow-list (for example a framework's own adapter product, Hono's Node adapter), the pattern name "ports and adapters", and identifiers waiting for Q-RP-01 (phase 2 spec file names, `Q-API-adapter-*` ids, retired `@better-effect/adapter-*` names, the ledger disposition value) | QG-12, QG-00 | `check-xref.mjs` banned-word scan over the doc set of `phase3/scripts-split/drive-docs.json` with the allow-list in `phase3/scripts-voice3/adapter-allow.json` | CI |
| **Complexity (DL-70):** ESLint core `complexity` and `max-depth` (section 4.2); no eslint-plugin-sonarjs (its LICENSE file is the SONAR Source-Available License). Backlog **LB-01**: our own clean-room `cognitive-complexity` rule in `@better-effect/lint`, written from the published metric (G. Ann Campbell, 2017 white paper), no Sonar code or text | QG-11 | L1 borrowed core rules now; LB-01 later | L1 |
| **Duplicate code (DL-71):** jscpd 5.4.3 (MIT, `npm view` 30 Nov), `minLines` 5, `minTokens` 50, no overall-percentage gate; fails on any new clone in changed files compared with an ephemeral baseline built from `origin/main` (no stored baseline file); fix message "extract into a shared helper or airlock". Exact CLI flags not verified against an installed copy (install was not possible in the 30 Nov session): Q-LT-30 | QG-11 | `better-effect check` step 5a | step 5a |

### 3.5 Propagation record (29 Nov evening): removed exports, packages that depend on a library, changed defaults

No rule is removed by this pass. The table says, for each evening decision, which rule or note was re-pointed, which is re-scoped, and where a rule would be moot.

| Decision | Rule or note touched | Result |
|---|---|---|
| DL-27: `runOrThrow` removed, `run` never throws | 7 `no-nested-run` (the phase 2 `lint.md` text flags `run(...)` or `runOrThrow(...)`) | Re-pointed: the rule matches `run` only. A rule that bans the removed export would be moot: the import no longer compiles, so the compiler is the check |
| DL-27 | 11 `no-ignored-outcome` | Re-pointed and widened: it now names the result of `run`, because a result that is awaited but never checked is the one way left to lose a failure at an edge. Severity question: Q-LT-13 |
| DL-27 | §3.4 row "`run` returns a plain Promise" | Reworded: resolves to one of four kinds and never rejects; a second API check row lists the removed exports |
| DL-29: `fromPromise` removed | 49 `no-raw-throwing-call` | Re-pointed: the fix text offers the inline airlock for a one-off call. A ban rule would be moot (compile error) |
| DL-29 | unicorn `no-null` rejection reason (§4.3) | Reason shortened: the `fromPromise` part is gone |
| DL-34: `deferred` removed, native first | 47 `no-platform-duplicate` | Extended: a hand-written settle-once holder is a known pair with `Promise.withResolvers()`. A ban rule for `deferred` would be moot (compile error). Rule 24 `no-unbounded-capacity` is unchanged: `channel` and `semaphore` stay |
| DL-05: no packages that depend on a library | 30, 31, 34, 46, 48, 49, the agent note of 7; unicorn `no-process-exit` note; unicorn `prefer-top-level-await` reason | Re-scoped to recipes in user code, as listed in `phase3/recipes-plan.md` §5. None is moot. Two recognition questions stay open: Q-P3-15 (the failure map), Q-P3-17 (hard-deadline edges) |
| DL-05 | `phase2/api/lint.md` section title "HTTP and RPC integrations" | Not edited here: `phase2/` belongs to another area of this pass. New title when it is revised: "Inbound airlock recipes (HTTP, RPC)" |
| DL-05 | API check, banned-word list | Candidate entry only: the retired word "adapter" (Q-P3-20, open) |
| DL-28: scope exit default abort | new rule 52 `explicit-scope-exit`; 36 `no-floating-spawn` (Q-LT-03 wording) | Rule added. Q-LT-03 reworded: children of a scope are aborted and awaited by default, joined when `onExit: 'join'` is stated |
| DL-31: `@better-effect/cli` replaces `@better-effect/codemod` | 50 `no-effect-import` fix text; §2.2; §5 `migrate-from-effect`; Q-LT-07 | Re-pointed to `be upgrade` |
| DL-32: `wire` lazy, parallel, typed build failures | 19 `no-result-in-factory`; 20 `no-handle-in-op-body` | 19: re-point pending (Q-LT-14). 20: unchanged; the `lazy(() => wire(…))` idiom is no longer needed for warm containers, but creating `wire` inside an op body is still flagged |
| DL-33: retry defaults match Effect | new rule 53 `no-instant-network-retry`; 22 `no-unfiltered-retry` | Rule added. 22 unchanged |
| DL-36: Minimum Common Web API in core; Node ≥ 24 | new rule 54 `core-mcwa-only`; Node notes in §1 and §8 | Rule added (repo only). Node floor notes updated |
| DL-37: no top-level await | new rule 55 `no-top-level-await`; `be check` step 7 dist scan; unicorn `prefer-top-level-await` reason | Rule and scan added (repo only) |
| Q-P3-23 (not decided): DV-10, DV-11, DV-14 | P1 `explicit-concurrency`, P2 `race-semantics` (§3.2b); note on 48 `no-unsafe-transient` | Listed as proposed and open. Nothing decided |

Named elsewhere, not catalogued here: G1 QG-04 names a new warning `no-op-in-public-signature` (an exported function of a library package returns `Op` only when the package opts in). It is outside the brief of this pass and is recorded as Q-LT-17, so it is not lost.

### 3.6 Propagation record (pass 4, 30 Nov): DL-41 to DL-62, G8 EA-01 to EA-15, PC-117 to PC-119

Section 3.5 is the record of the evening pass and is not edited. This table is the record of pass 4.

| Decision | Rule, check or text touched | Result |
|---|---|---|
| DL-47 `no-conflicting-dep-names` | new rule 56; L3 lane; `better-effect check` step 4 | Rule added (whole program, typed). Scope per package: Q-LT-26 |
| DL-62 / Q-P3-36 `unwrap` | new rule 57 `unwrap-at-edges` | Rule added, error |
| DL-50 ops named at definition | 42 `name-your-ops` | Severity warn → error; message shows `op<Spec>('name')(…)` |
| DL-58 C4 `name`, not `_tag` (PC-118) | new rule 58 `no-underscore-tag`; rows 3, 4, 8, 9, 10, 22, 39, 40; §3.4 | Rule added; the eight messages say `name`. Rule names that contain "tag" are not renamed (Q-P3-04 is open; Q-LT-23 lists them) |
| G8 EA-07 interface segregation | new rule 59 `no-unused-deps` | Rule added, warning |
| G8 EA-01 KISS, EA-04 single responsibility | §4.2 `complexity`, `max-lines` | Citations added. `max-lines` 400 matches EA-04. EA-01 names sonarjs cognitive complexity (max 15), which the licence rule excludes: ESLint core `complexity` stands in (Q-LT-20) |
| G8 EA-03, DL-42, Q-LT-19 | jscpd as step 5a of `better-effect check`; tooling table row | Added |
| DL-54 airlock transient retry | 48 `no-unsafe-transient` | Now checks the `transient` flag on error classes and rejects deadlock and serialization errors on a statement-level airlock. The sentence "whether transient retry stays on by default is open" is gone: it is on for new code |
| DL-49 fix messages, batches, command name | §2.2, §2.3, §2.4, §3.4 | `better-effect check`; agent mode with `CHECK_DEFAULTS.agentBatchSize` = 10; CI check `be/fix-message-missing` |
| DL-51 banned word "adapter" | §3.4 | Was a candidate entry (section 3.5, Q-P3-20); now a banned-word check with three stated exceptions |
| DL-55 / PC-119 `onShutdown` | §3.4 | `onExit` accepted only on `scope` options |
| DL-55 rules page | §2.4 | Generated from the catalogue |
| DL-59 parity re-checks | P1 `explicit-concurrency`; P2 `race-semantics` | P1 dropped; P2 accepted as row 60, preset `migrate-from-effect` |
| DL-48 idempotency as a type | §3.4 | Compiler check with a type test; no lint rule |
| DL-62 shim, DL-52 0.x, DL-53 Renovate, DL-60 MoSCoW, DL-61 `wire` details | §3.4 (shim row); row 19 note (Q-LT-14 still open) | No rule changes. DL-61 adds typed build failures for `lazy` and `keyed`, which widens Q-LT-14 |
| DL-46 `errors` (was `suppressed`) | none | This document never named the field |
| Q-P3-04 rule names | none | Still open. No rule renamed |

## 4. Borrowed rules (QG-11: do not reinvent general lint)

All borrowed rules are MIT (typescript-eslint, unicorn) or part of ESLint core (MIT). Every row has an agent-facing note; the formatter (section 2.3) prints that note instead of the tool's own message. `eslint-plugin-sonarjs` is LGPL and is excluded; nothing from it is copied.

### 4.1 typescript-eslint `strict-type-checked` (8.74.0): the exact list

Source: the `strict-type-checked` flat config of `@typescript-eslint/eslint-plugin` 8.74.0 (published 23 Nov 2026), with every rule that the config does not turn off. It contains **71** `@typescript-eslint/*` rules. 68 are native in Rslint 0.10.1; 3 are not (bold below): they run in the L2 ESLint pass only if we keep that pass, otherwise they are dropped (Q-LT-12). Options set by the config itself: `ban-ts-comment` (`minimumDescriptionLength: 10`), `restrict-plus-operands`, `restrict-template-expressions` (all `allow*` false), `return-await` (`error-handling-correctness-only`).

| # | Rule (`@typescript-eslint/`) | Types | Rslint native | Agent-facing note (what is wrong, how to fix) |
|---|---|---|---|---|
| 1 | `await-thenable` | yes | yes | `await` on a value that is not a promise. Fix: remove the `await`. |
| 2 | `ban-ts-comment` | no | yes | A `@ts-ignore`/`@ts-expect-error` comment with no reason. Fix: remove it by fixing the type, or write a reason of 10+ characters after the directive. |
| 3 | `no-array-constructor` | no | yes | `new Array(...)` / `Array(...)` is ambiguous. Fix: use an array literal `[a, b]`, or `Array.from({ length: n })`. |
| 4 | `no-array-delete` | yes | yes | `delete arr[i]` leaves a hole. Fix: use `arr.splice(i, 1)`. |
| 5 | `no-base-to-string` | yes | yes | A value without a useful `toString` is turned into a string and prints `[object Object]`. Fix: format the fields you need explicitly (`JSON.stringify`, or `String(x.id)`). |
| 6 | `no-confusing-void-expression` | yes | yes | A call that returns nothing is used as a value (for example `() => log(x)` as an expression). Fix: put the call in a block `{ log(x); }`. Config: `ignoreArrowShorthand: true`. |
| 7 | `no-deprecated` | yes | yes | Using an API marked `@deprecated`. Fix: switch to the replacement named in the deprecation note. |
| 8 | `no-duplicate-enum-values` | no | yes | Two enum members have the same value. Fix: change one value (and prefer a union of string literals over an enum). |
| 9 | `no-duplicate-type-constituents` | yes | yes | A union or intersection lists the same type twice. Fix: remove the duplicate. |
| 10 | `no-dynamic-delete` | no | yes | `delete obj[key]` with a computed key. Fix: use a `Map`, or build a new object without the key. |
| 11 | `no-empty-object-type` | no | yes | `{}` as a type means "anything but null". Fix: use `object`, `unknown` or `Record<string, never>`, whichever you mean. |
| 12 | `no-explicit-any` | no | yes | `any` switches the compiler off for this value. Fix: use `unknown` and narrow, or a generic. Never `as any` to silence an error. |
| 13 | `no-extra-non-null-assertion` | no | yes | Two `!` in a row. Fix: remove one (better: remove both and narrow). |
| 14 | `no-extraneous-class` | no | yes | A class with only static members or nothing in it. Fix: export plain functions and constants from the module. |
| 15 | `no-floating-promises` | yes | yes | A promise is started and nobody waits for it, so its error is lost. Fix: `await` it, `return` it, or hand it to a scope (`group.spawn`). `void p` is not an accepted fix here. |
| 16 | `no-for-in-array` | yes | yes | `for...in` over an array walks keys, not items. Fix: `for (const x of arr)`. |
| 17 | `no-generated-empty-object-type` | no | **no** | Compiler-generated empty object type. Fix: write the intended type explicitly (not found natively in Rslint 0.10.1: runs on the ts-eslint pass or is dropped, see Q-LT-12). |
| 18 | `no-implied-eval` | yes | yes | `setTimeout("code")` or `new Function(...)` evaluates a string. Fix: pass a function. Eval is banned in our source (QG-02). |
| 19 | `no-invalid-void-type` | no | yes | `void` used outside a return type or generic default. Fix: use `undefined`, or remove it. |
| 20 | `no-meaningless-void-operator` | yes | yes | `void x` where `x` is already void/undefined. Fix: remove the `void`. |
| 21 | `no-misused-new` | no | yes | `new` declared in an interface or `constructor` in a type. Fix: declare a class, or a construct signature the right way. |
| 22 | `no-misused-promises` | yes | yes | A promise is passed where a plain function or condition is expected (event handler, `if (promise)`). Fix: wrap in a handler that awaits and handles errors, or `await` before the `if`. |
| 23 | `no-misused-spread` | yes | yes | Spreading a string, promise, Map or class instance gives surprising results. Fix: use `Array.from`, `[...map]`, or copy fields explicitly. |
| 24 | `no-mixed-enums` | yes | yes | An enum mixes number and string members. Fix: use string-literal unions instead of enums. |
| 25 | `no-namespace` | no | yes | `namespace` is not erasable syntax (QG-14, hard rule). Fix: use a module and named exports. |
| 26 | `no-non-null-asserted-nullish-coalescing` | no | yes | `x! ?? y`: the `!` makes the `??` dead. Fix: remove the `!`. |
| 27 | `no-non-null-asserted-optional-chain` | no | yes | `a?.b!` claims the optional chain cannot be empty. Fix: handle the undefined case or restructure. |
| 28 | `no-non-null-assertion` | no | yes | `x!` tells the compiler to trust you. Fix: narrow with an `if`, or return a typed failure for the missing case. |
| 29 | `no-redundant-type-constituents` | yes | yes | A union member is swallowed by another (`string | "a"`, `any | X`). Fix: remove the redundant member. |
| 30 | `no-require-imports` | no | yes | `require()` in an ES module. Fix: use `import`. |
| 31 | `no-this-alias` | no | yes | `const self = this`. Fix: use an arrow function, or bind explicitly. |
| 32 | `no-unnecessary-boolean-literal-compare` | yes | yes | `x === true` on a boolean. Fix: write `x` (or `!x`). |
| 33 | `no-unnecessary-condition` | yes | yes | A check that the types say is always true or false (often a missing `undefined` in the type, or a stale guard). Fix: remove the check, or fix the type if the value really can be missing. |
| 34 | `no-unnecessary-template-expression` | yes | yes | A template literal that adds nothing. Fix: use the plain string or value. |
| 35 | `no-unnecessary-type-arguments` | yes | yes | A type argument equal to the default. Fix: remove it. |
| 36 | `no-unnecessary-type-assertion` | yes | yes | `as T` that does not change the type. Fix: remove the assertion. |
| 37 | `no-unnecessary-type-constraint` | no | yes | `<T extends any>` or `extends unknown`. Fix: write `<T>`. |
| 38 | `no-unnecessary-type-conversion` | yes | yes | `String(s)`, `Number(n)` on a value that already has that type. Fix: remove the conversion. |
| 39 | `no-unnecessary-type-parameters` | yes | yes | A type parameter used only once adds no safety. Fix: replace it with the concrete type, or `unknown`. |
| 40 | `no-unsafe-argument` | yes | yes | An `any` value is passed as an argument. Fix: validate or narrow it first (`decode(schema)(input)`). |
| 41 | `no-unsafe-assignment` | yes | yes | An `any` value is assigned to a typed variable. Fix: validate it with a schema, or type the source. |
| 42 | `no-unsafe-call` | yes | yes | Calling a value typed `any`. Fix: type it, or narrow with `typeof x === "function"`. |
| 43 | `no-unsafe-class-instance-assignment` | yes | **no** | Assigning an `any`-typed value to a class instance member (not found natively in Rslint 0.10.1). Fix: type the value. |
| 44 | `no-unsafe-declaration-merging` | no | yes | A class and interface with the same name merge silently. Fix: rename one, or use a type alias. |
| 45 | `no-unsafe-enum-assignment` | yes | **no** | Assigning a non-enum value to an enum type (not found natively in Rslint 0.10.1). Fix: avoid enums; use literal unions. |
| 46 | `no-unsafe-enum-comparison` | yes | yes | Comparing an enum to a plain value. Fix: compare with the enum member, or drop the enum for a literal union. |
| 47 | `no-unsafe-function-type` | no | yes | The `Function` type accepts any callable. Fix: write the real signature `(a: A) => B`. |
| 48 | `no-unsafe-member-access` | yes | yes | Reading a property of an `any` value. Fix: narrow or validate the value first. |
| 49 | `no-unsafe-return` | yes | yes | Returning an `any` value from a typed function. Fix: validate or narrow before returning. |
| 50 | `no-unsafe-unary-minus` | yes | yes | Unary `-` on a value that is not a number or bigint. Fix: convert to a number first. |
| 51 | `no-unused-expressions` | no | yes | An expression statement does nothing. Fix: remove it, or assign/call what you meant (a lone `p;` or `use(x);` is often a missing `await`). |
| 52 | `no-unused-vars` | no | yes | A variable, import or parameter is never used. Fix: remove it, or prefix an intentionally unused parameter with `_`. |
| 53 | `no-useless-constructor` | no | yes | A constructor that only calls `super(...)` or is empty. Fix: delete it. |
| 54 | `no-useless-default-assignment` | yes | yes | A default value that can never apply (the value is never undefined). Fix: remove the default. |
| 55 | `no-wrapper-object-types` | no | yes | `String`, `Number`, `Boolean` as types. Fix: use `string`, `number`, `boolean`. |
| 56 | `only-throw-error` | yes | yes | Throwing something that is not an `Error`. Fix: throw an `Error` (a defect), or `return fail(new NamedError(...))` for an expected failure. |
| 57 | `prefer-as-const` | no | yes | `as "a"` where `as const` is meant. Fix: use `as const`. |
| 58 | `prefer-literal-enum-member` | no | yes | An enum member computed from an expression. Fix: use literal values, or drop the enum. |
| 59 | `prefer-namespace-keyword` | no | yes | `module Foo {}` syntax. Fix: namespaces are banned anyway: use a module. |
| 60 | `prefer-promise-reject-errors` | yes | yes | `Promise.reject(x)` with a non-Error. Fix: reject with an `Error`. |
| 61 | `prefer-reduce-type-parameter` | yes | yes | `reduce(...) as T`. Fix: pass the type as a type argument `reduce<T>(...)`. |
| 62 | `prefer-return-this-type` | yes | yes | A method returns its own class instead of `this`. Fix: annotate the return type as `this`. |
| 63 | `related-getter-setter-pairs` | yes | yes | A getter and setter with different types. Fix: make both use the same type. |
| 64 | `require-await` | yes | yes | An `async` function with no `await`. Fix: remove `async` (return the value or promise), or add the missing `await`. Inside an op body, a missing `await` before `use(...)` is the usual cause. |
| 65 | `restrict-plus-operands` | yes | yes | `+` on mixed types (string + number, any). Fix: convert explicitly, or use a template literal. |
| 66 | `restrict-template-expressions` | yes | yes | A template literal embeds a value that is not a string (number, nullish, object). Fix: convert it on purpose (`String(n)`, `x.id`). Never embed a secret: see `no-leaked-secret`. |
| 67 | `return-await` | yes | yes | `return await` rules for try/catch (config: `error-handling-correctness-only`). Fix: inside `try` use `return await p`; outside, plain `return p`. |
| 68 | `triple-slash-reference` | no | yes | `/// <reference>` comment. Fix: use `import` or the `types` array in tsconfig. |
| 69 | `unbound-method` | yes | yes | A class method is read without being bound, so `this` is lost. Fix: call it as `obj.method()`, or use an arrow function. |
| 70 | `unified-signatures` | no | yes | Two overloads that differ by one parameter. Fix: merge them into one signature with a union or optional parameter. |
| 71 | `use-unknown-in-catch-callback-variable` | yes | yes | `.catch((e) => ...)` gives `e` the type `any`. Fix: annotate `(e: unknown)` and narrow. |

Our deviations from the stock config (each is a proposal, Q-LT-08):

| Rule | Setting | Reason |
|---|---|---|
| `no-confusing-void-expression` | `ignoreArrowShorthand: true` | Op callbacks such as `() => use(x)` are common and fine. |
| `no-floating-promises` | `ignoreVoid: false`, `ignoreIIFE: false` | `void p` hides an orphan promise; `no-orphan-promise` handles the op-specific case. |
| `no-misused-promises` | `checksVoidReturn: { attributes: false }` only if a UI framework package needs it | Default is strict. |
| `no-namespace`, `no-mixed-enums`, `prefer-literal-enum-member` | keep on | Enums and namespaces are banned by the erasable-syntax rule; `tsc --erasableSyntaxOnly` is the real check. |

Extra rules from outside `strict-type-checked` (all MIT, all native in Rslint 0.10.1):

| # | Rule (`@typescript-eslint/`) | Types | Agent-facing note |
|---|---|---|---|
| X1 | `switch-exhaustiveness-check` (`considerDefaultExhaustiveForUnions: false`) | yes | A `switch` over a union misses a case. Fix: add the case, or end with `default: return x satisfies never;`. Backs `no-nonexhaustive-switch`. |
| X2 | `consistent-type-imports` | no | A type is imported as a value. Fix: `import type { T }` (needed for type stripping). |
| X3 | `no-import-type-side-effects` | no | `import { type A }` keeps an empty import. Fix: `import type { A }`. |
| X4 | `no-unsafe-type-assertion` | yes | `as T` that narrows or changes the type unsafely. Fix: validate with `decode(schema)(input)` or narrow with a type guard. Closes the `as any` / `as T` escape hatches behind G1 and G2. |
| X5 | `promise-function-async` | yes | A function returning a promise is not marked `async`, so a sync throw escapes as a defect. Fix: add `async`. |
| X6 | `prefer-readonly` | yes | A private member is never reassigned. Fix: mark it `readonly`. Helps G7 (no hidden mutable state). |
| X7 | `no-shadow` | no | A variable hides one from an outer scope. Fix: rename the inner one. |

### 4.2 ESLint core limits: proposed thresholds

Thresholds are proposals to be tuned against the first real code (Q-LT-08): measure the P95 of the existing prototype code first, then set the limit just above it. Defaults for comparison are ESLint's own. Tests (`**/*.test.ts`) are exempt from the length and nesting limits.

| Rule | recommended | strict | ESLint default | Agent-facing note |
|---|---|---|---|---|
| `complexity` | 10 | 8 | 20 | Too many branches in one function. Fix: split it into named helpers, return early, or replace an `if` chain with a lookup table. (This is the stand-in for G8 EA-01, see below the table.) |
| `max-depth` | 3 | 2 | 4 | Blocks nested too deeply. Fix: return early, or move the inner block into a named function. |
| `max-nested-callbacks` | 3 | 2 | 10 | Callbacks nested too deeply. Fix: use `await`, or name the inner function. |
| `max-lines-per-function` | 50 (skip blanks, comments, IIFEs) | 40 | 50 (off by default) | Function is too long to read at a glance. Fix: extract named steps (`suggest-extract` points at repeats). |
| `max-params` | 3 | 3 | 3 (off by default) | Too many parameters. Fix: group them into one options object, passed last (QG-14). |
| `id-length` | off (DL-138: never in `recommended`) | off | off (ESLint default min 2) | **min 2** plus the reviewed short-name list (G8 PC-121): error in `internal` (our repository); for users only in the polish loop (Q-LT-36). Fix: give the argument or parameter a meaningful name, for example `group` instead of `s`. |
| `max-lines` | 400 (skip blanks, comments) | 300 | 300 (off by default) | File is too long. Fix: split by concept into modules. (G8 EA-04 single responsibility names this limit: "max-lines 400".) |
| `no-restricted-imports` | `effect`, `@effect/*` (patterns) | same | off | Effect must never be imported here (clean room, ST-46). Fix: use the better-effect function; see the migration table. |
| `no-restricted-syntax` | `TSEnumDeclaration`, `TSModuleDeclaration` (non-ambient), `TSParameterProperty` | same | off | Not erasable syntax: it does not run under Node type stripping. Fix: use a union of literals, a module, or an explicit field. (Editor hint; `tsc --erasableSyntaxOnly` is the authority.) |
| `no-eval`, `no-new-func` | error | error | off | String evaluation is banned in our source (QG-02: debuggable, stripped-safe). Fix: pass a function. |
| `no-await-in-loop` | warn | error | off | `await` in a loop runs steps one after another. Fix: if they are independent, use `all(...)` in a scope; if order matters, keep the loop and add a comment. |
| `eqeqeq` | error (`always`) | error | off | `==` coerces types. Fix: use `===`. |
| `no-console` | error in `packages/*/src`, off elsewhere | same | off | Libraries must not print. Fix: use the op's logger or tracing. |
| `no-return-assign` | error | error | off | An assignment is returned from a function. Fix: assign on its own line. |

Not adopted: `max-statements` (overlaps `max-lines-per-function`), `require-atomic-updates` (many false positives), `no-param-reassign` (conflicts with options-object updates).

**G8 EA-01 (KISS) and EA-04 (single responsibility), added in pass 4.** EA-04 asks for "module size limit in lint (max-lines 400)": that is the `max-lines` row above, unchanged. EA-01 asks for "complexity lint (sonarjs cognitive complexity, max 15)". That rule lives in `eslint-plugin-sonarjs`, and version 4.2.3 is **LGPL-3.0-only** (checked 30 Nov with `npm view`). The project rule allows only permissive licences, and this plan excluded the package on 29 Nov for the same reason. So EA-01 is enforced today by ESLint core `complexity` (MIT, native in Rslint): cyclomatic complexity, not cognitive, at 10 (`recommended`) and 8 (`strict`). The two measures differ: cyclomatic counts branches, cognitive also weighs nesting; `max-depth` (3) and `max-nested-callbacks` (3) cover part of the nesting side. Which of these holds is Q-LT-20. Use these instead (verified 30 Nov):

- ESLint core `complexity` + `max-depth` (`eslint` 10.16.0, MIT). Used here.
- `@biomejs/biome` 2.6.9 (MIT OR Apache-2.0), rule `noExcessiveCognitiveComplexity`: a real cognitive-complexity rule, but it means running a second linter for one rule. Not run here.
- `eslint-plugin-sonarjs` 4.2.3: not allowed (LGPL-3.0-only) unless the user grants an exception for a tool that is only run, never shipped.
- ESLint core `no-empty` (default options), borrowed 1 Dec (DL-85, Q-P3-48) in place of our dropped `no-empty-catch`, with our agent fix note: "An empty block swallows what happened. Fix: recover by name (`recover(op, { X: … })`), or log and rethrow." In every preset.

### 4.3 unicorn subset (80.0.0, MIT)

29 of 385 rules, chosen for a better-effect reason (G-id or QG in the third column). 15 are native in Rslint, 14 load through the JS plugin under prefix `uni` (not the reserved prefix `unicorn`). Verified firing: `no-array-reduce` as JS plugin and `prefer-structured-clone` native. `prefer-abort-signal-timeout` as JS plugin did not fire on my one test snippet: its pattern needs a second look (S3).

| # | Rule (`unicorn/`) | QG | Rslint | Fix kind | Agent-facing note (what is wrong, how to fix) |
|---|---|---|---|---|---|
| 1 | `prefer-structured-clone` | QG-11 | native | fix | `JSON.parse(JSON.stringify(x))` as a deep copy loses dates, maps and undefined. Fix: `structuredClone(x)`. |
| 2 | `prefer-abort-signal-timeout` | QG-14 | JS plugin (`uni/`) | fix | An `AbortController` aborted by `setTimeout` by hand. Fix: `AbortSignal.timeout(ms)`. |
| 3 | `prefer-abort-signal-any` | QG-14 | JS plugin (`uni/`) | fix | Abort events forwarded between signals by hand. Fix: `AbortSignal.any([a, b])`. |
| 4 | `prefer-dispose` | QG-10 G4 | JS plugin (`uni/`) | suggestion | Manual `try`/`finally` cleanup of a disposable. Fix: `using` or `await using`. Complements `no-undisposed-handle`. |
| 5 | `no-using-resource-escape` | QG-10 G4 | JS plugin (`uni/`) | none | A `using` resource is returned, exported or captured past its block. Fix: keep every use inside the block. Complements `no-escaping-lease-value`. |
| 6 | `prefer-promise-with-resolvers` | QG-11 | JS plugin (`uni/`) | fix | `new Promise` used only to grab `resolve` and `reject`. Fix: `Promise.withResolvers()`. |
| 7 | `no-useless-promise-resolve-reject` | QG-11 | JS plugin (`uni/`) | fix | `return Promise.resolve(x)` or `Promise.reject(e)` inside an async function. Fix: `return x` or `throw e`. |
| 8 | `no-multiple-promise-resolver-calls` | QG-10 G6 | JS plugin (`uni/`) | none | `resolve` or `reject` can run twice on one path; the second call is silently ignored. Fix: return after the first call. |
| 9 | `no-await-in-promise-methods` | QG-10 G5 | native | fix | `await` inside the argument of `Promise.all` and friends runs the work in sequence. Fix: pass the promises un-awaited (inside an op: `use(all([...]))`). |
| 10 | `no-single-promise-in-promise-methods` | QG-11 | native | fix | `Promise.all([x])` with one element. Fix: `await x`. |
| 11 | `no-async-iterator-callback` | QG-10 G3 | JS plugin (`uni/`) | none | An `async` callback passed to a synchronous iterator helper (`map`, `filter`) produces promises nobody awaits. Fix: collect the promises and await them in a scope, or use a `for...of` loop with `await`. |
| 12 | `no-thenable` | QG-10 G1 | native | none | An object or class with a `then` member is treated as a promise by `await`. Fix: rename the member. |
| 13 | `no-array-callback-reference` | QG-10 G2 | native | suggestion | A function is passed by name to `map`, `filter` and similar, so it also receives the index and array (an op would receive them as deps and context). Fix: wrap it `(x) => fn(x)`. |
| 14 | `no-for-each` | QG-10 G5 | native | fix | `forEach` with an async callback starts promises nobody awaits, and `await` inside does not wait. Fix: `for (const x of xs)` with `await`, or `all(xs.map(...))`. |
| 15 | `no-array-reduce` | QG-11 | JS plugin (`uni/`) | none | `reduce` with a non-trivial callback is hard to read. Fix: use a `for...of` loop with an accumulator variable. |
| 16 | `no-nested-ternary` | QG-11 | native | suggestion | A ternary inside a ternary. Fix: use `if`/`else` or a small named function. |
| 17 | `no-negated-condition` | QG-11 | native | fix | `if (!a) {...} else {...}` or `!a ? x : y`. Fix: swap the branches and drop the `!`. |
| 18 | `no-lonely-if` | QG-11 | native | fix | An `if` that is the only statement in an `else` block. Fix: write `else if`. |
| 19 | `no-useless-else` | QG-11 | JS plugin (`uni/`) | fix | `else` after a branch that already returns or throws. Fix: remove the `else` and unindent. |
| 20 | `prefer-early-return` | QG-11 | JS plugin (`uni/`) | none | The whole rest of a function is wrapped in one `if`. Fix: invert the condition and return early. |
| 21 | `error-message` | QG-02 | native | none | An `Error` is created without a message. Fix: pass a message that says what failed. |
| 22 | `throw-new-error` | QG-02 | native | fix | `Error(...)` or `throw Error(...)` without `new`. Fix: write `new Error(...)`. |
| 23 | `no-instanceof-builtins` | QG-10 G1 | native | suggestion | `x instanceof Array/Error/Promise` breaks across realms. Fix: `Array.isArray(x)`; `typeof x.then === "function"` for promises; a `name` check for failures (DL-58). Complements `no-instanceof-failure`. |
| 24 | `prefer-node-protocol` | QG-14 | native | fix | Built-in module imported without the `node:` prefix. Fix: `import fs from "node:fs"`. |
| 25 | `no-process-exit` | QG-10 G4 | JS plugin (`uni/`) | none | `process.exit()` skips cleanup. Fix: set `process.exitCode` and let the scope finish (the process-main recipe, `airlocks/main.ts`, handles shutdown). |
| 26 | `no-top-level-side-effects` | QG-08 | JS plugin (`uni/`) | none | A module does work when imported, which blocks tree-shaking. Fix: move the work into a function called by the user. Library `src/` only. |
| 27 | `no-abusive-eslint-disable` | QG-00 | JS plugin (`uni/`) | none | A lint-disable comment with no rule name. Fix: name the rule and add `-- reason`. Agents must not silence lint to finish. |
| 28 | `expiring-todo-comments` | QG-13 | native | none | A TODO without an expiry or ticket. Fix: add an expiry condition or an issue id, or do it now (nothing is silently deferred). Repo only. |
| 29 | `filename-case` | QG-14 | native | none | A file name is not kebab-case. Fix: rename the file. Repo only. |

Rejected from unicorn (with reason): `no-null` (null is the platform's own absence value in JSON and the DOM), `prefer-top-level-await` (conflicts with the DL-37 ban on top-level await in our packages, and with the process-main recipe), `no-barrel-files` (package entry points are barrels), `prefer-date-now` (conflicts with `no-ambient-clock`), `custom-error-definition` (may conflict with the `NamedError` shape: test first), `prefer-error-is-error` (needs an `Error.isError` runtime; the Node floor is 24 since DL-36, but every other target of `phase3/runtime-compat-matrix.md` must have it too: Q-LT-16), `no-useless-undefined` (noisy next to `ok(undefined)`), `no-static-only-class`, `no-unnecessary-await` and `no-this-assignment` (duplicates of typescript-eslint rules), `consistent-function-scoping` (noisy).

## 5. Presets

All presets are generated from the catalogue (`adopt` also from the ledger column, DL-120) (`be.configs.*` for our rules, `be.borrowed.*` for section 4). A preset is a flat-config array that works on Rslint and ESLint; rules with `needs: types` are included only in `be.configs.typed`.

| Preset | better-effect rules | Borrowed rules | Severity policy | Use |
|---|---|---|---|---|
| `recommended` | **54**: every row marked `R` in section 3 (all QG-10 guarantee rules, all voice-named rules except `suggest-extract`, the five D-37 tier 1 rules, since the evening review `explicit-scope-exit` and `no-instant-network-retry`, and since pass 4 `no-conflicting-dep-names`, `unwrap-at-edges`, `no-underscore-tag` and `no-unused-deps`) | typescript-eslint `strict-type-checked` (71) + X1-X7; core limits at the "recommended" column; unicorn subset (29; `expiring-todo-comments`, `filename-case`, `no-top-level-side-effects` only for the repo's own config) | Severity column as written in section 3; borrowed rules error | Default for users and for our repo. |
| `strict` | **60**: `recommended` + `no-tag-on-data`, `no-unbounded-capacity`, `no-unlisted-secret`, `no-dynamic-span-name`, `no-leaky-failure-body`, `suggest-extract` | Same set with the "strict" thresholds | Every warning is an error; `--max-warnings 0`; unused disable directives are errors; every disable needs `-- reason` | CI of our repo and of users who want the full net. |
| `migrate-from-effect` | **58**: `recommended` + `no-effect-import` + `no-effect-construct` + `race-semantics` (DL-59, DV-11); `explicit-scope-exit` (in `recommended`) makes every migrated `scope` state `onExit`; `name-your-ops`, `no-underscore-tag` and `unwrap-at-edges` (in `recommended`) catch what the codemod could not name, rename or place; `no-raw-throwing-call` is raised to error; `no-generator-ops` and `no-pipe-chains` (already errors) catch `Effect.gen` and `pipe` remnants | Only `no-restricted-imports` (`effect`, `@effect/*`). Style limits and unicorn are off, so pre-existing code style does not block "zero findings" | Everything error | Safety net after the automatic migration, and the loop condition of the harness polish loop of `be upgrade` (DL-31): `better-effect check --preset migrate-from-effect` fails while any Effect import or pattern remains (voice, QG-03.3). `better-effect check` also scans `package.json` and the lockfile for `effect` and `@effect/*` (`be/no-effect-dependency`). After zero findings, switch the project to `recommended`. |
| `adopt` | **1 today, then generated** (DL-120; DL-164 made `no-magic-option-values` internal only): `no-raw-library-call` as a warning, plus one rule per API generated from the ledger column "plain-TS pattern this replaces" (the column is new; no generated rule exists yet) | none beyond `recommended` | Warnings only, opt-in; the CLI polish loop works through findings in batches of 10 and also turns on `id-length` (DL-138; Q-LT-36) | Plain TypeScript code adopting better-effect (migration path 2). Release eval: a smaller model (for example Sonnet) running the adopt loop on sample apps must reach zero findings with tests passing (G6 QS-53) |
| `internal` | **63**: `strict` + `core-mcwa-only` (files `packages/core/src/**`) + `no-top-level-await` (files `packages/*/src/**`) | Same as `strict`, plus `expiring-todo-comments`, `filename-case`, `no-top-level-side-effects` and `id-length` (min 2, error; DL-138) | As `strict` | Our own repository only. Not exported from `be.configs`; users never load it (a user application may use top-level await and Node APIs). |

How the numbers moved on 2 Dec (DL-164, counted by hand; confirm with the recount script): row 65 `no-magic-option-values` moves from `R` to `I`: recommended 55 → 54; strict 61 → 60; migrate-from-effect 59 → 58; internal 63 unchanged (row 65 now enters through `I`); adopt 2 → 1.

How the numbers moved on 30 Nov late afternoon (counted by hand from row 63; confirmed by `phase3/scripts-h11/recount-lint.mjs` on 1 Dec): catalogue 62 → 63 (row 63 `no-mixed-rate-limiters`, Q-LT-32); recommended 51 → 52; strict 57 → 58; migrate-from-effect 54 → 55; internal 59 → 60.

How the numbers move in pass 4 (script output, `phase3/scripts-pass4/a4/recount-lint.mjs`): catalogue 55 → 60; recommended 45 → 49; strict 51 → 55; migrate-from-effect 47 → 52; internal 53 → 57. Engines: L1 51 → 55, L2 4 → 4, L3 only 0 → 1.

How the numbers moved in the evening pass of 29 Nov (history, from the pass 1 script): catalogue 51 → 55; recommended 43 → 45; strict 49 → 51; migrate-from-effect 45 → 47; internal 53 (new). Engines: L1 47 → 51, L2 4 → 4.

Open: the D-37 text says `recommended` shows "five rules". The voice meta-rule (every guarantee has lint enforcement) needs the larger set. Q-LT-04.

## 6. Roll-out order

1. Spike S1-S5 (section 7) before anything else: they decide L2 and the Node, Bun and Deno claims.
2. Catalogue file (`catalogue.ts`: id, qg, severity, needs, fix, what, fixText, engine, presets, renamedFrom) and the generators: configs, `llms.txt` table, docs page, audit table.
3. Rules in this order: the 5 D-37 rules, then G3 (`forward-signal`, `no-orphan-promise`, `no-swallowed-abort`, `bound-hard-deadlines`), G4, G5 (`explicit-scope-exit` first: the deviations table names it as the enforcement of DV-05, and a deviation row with no working rule fails the audit), G6, G7, then `no-instant-network-retry` (DV-16), then the pass-4 rules that the deviations table names as enforcement (`no-underscore-tag` DV-35, `unwrap-at-edges` DV-36, `name-your-ops` DV-37, `no-unsafe-transient` DV-14), then QG-11 and QG-02 rules, then migration rules (`race-semantics` DV-11 with them). The two repo-only rules (`core-mcwa-only`, `no-top-level-await`) come with the first package build, before the first publish.
4. `better-effect check` skeleton with steps 1-5; add build-dependent steps 6-10 as the first package builds.
5. Wire the borrowed lists, measure real code, tune thresholds (Q-LT-08).

## 7. Open questions, verification spikes

### 7.1 Open questions (not decided here)

| Id | Question | Recommended answer used here | If the user decides otherwise |
|---|---|---|---|
| ~~Q-LT-01~~ | **Closed 30 Nov (DL-65, Q-P3-04).** Bans `no-…` naming the bug; "do this" rules are verb phrases; no `require-` prefix. Section 3.3 | — | — |
| Q-LT-02 | The 4 type-aware rules (`no-orphan-promise`, `no-tag-on-data`, `no-unmapped-failure`, `no-leaky-failure-body`) cannot run on Rslint 0.10.1. Ship an ESLint + typescript-eslint pass now (needs TS 5.9 or 6.0 beside TS 7, Q-API-lint-04), or wait for Rslint to expose types? | Ship the L2 pass now, only for these 4 rules, skipped when none is enabled; delete it when S1 passes. G3 needs `no-orphan-promise` now. | Wait: ship only the 60 syntax rules, mark G3 "lint enforcement partial" in the audit table. |
| Q-LT-03 | What exactly does `no-floating-spawn` flag? Children register automatically on `group.spawn`, and the scope aborts and awaits them when the body returns (the default since DL-28) or joins them (`onExit: 'join'`), so a "floating" spawn is not a lost promise. | My reading: `group.spawn` on a scope handle that outlives the scope body (stored, returned, used from a timer or callback). | Give the intended definition; the message and detector change. |
| Q-LT-04 | D-37 says `recommended` shows five rules. The voice meta-rule says each guarantee has lint enforcement. Is D-37 superseded? | Yes: `recommended` has 55 rules, D-37's five are the first in the roll-out. | Keep five in `recommended`, move the rest to `all`; QG-10 audit then points to `all`. |
| ~~Q-LT-05~~ | **Closed 30 Nov (DL-78, Q-P3-05).** Error: `no-floating-spawn`, `no-promise-all-of-ops`, `no-detached-work`, `no-shared-op-state`, `bound-hard-deadlines`; warning: `check-signal-in-loops`. `no-platform-duplicate` and `no-raw-throwing-call` keep the proposed severities (Q-LT-25) | — | — |
| Q-LT-06 | Add `no-effect-import` and `no-effect-construct` (rules 50-51) so the `migrate-from-effect` preset has something to enable? | Yes. | Make the preset only a bundle of existing rules plus `no-restricted-imports`, and do the Effect scan in `better-effect check` L3 only. |
| Q-LT-07 | Where does `better-effect check` live, and what is the bin called while the product name is open? Changed by DL-31: `@better-effect/cli` exists (`init`, `upgrade`, `eject`), and `check` is not one of its three commands. **Partly answered by DL-49 (30 Nov): the command is spelled `better-effect check`.** Still open: which package owns the bin, and whether `init`, `upgrade` and `eject` are spelled the same way (`better-effect upgrade`); the migration document still writes the working name `be upgrade` (Q-MIG-14). | `@better-effect/lint` bin for users (called by `cli upgrade` and installed by `cli init`), `scripts/check.ts` in our repo; bin name `be` as a working name. | `check` becomes a fourth command of `@better-effect/cli`. |
| Q-LT-08 | Thresholds in 4.2 and the deviations in 4.1: accept as starting values? | Yes, tune after measuring the first real code. | Give the numbers. |
| Q-LT-09 | Pin policy for pre-1.0 tools (Rslint 0.10.1, Rstest 0.12.6, Rstest 1.0.0-beta.1 on `beta`). | Exact pins, bump deliberately with a changeset; stay on 0.12.x until Rstest 1.0 is stable. | Move to Rstest 1.0 beta now. |
| Q-LT-10 | Bun and Deno: does "Rstest first" need Rstest itself to run there? | No: test the built `dist` under Bun and Deno with smoke scripts; Rstest runs on Node only. | Add a runner-neutral test layer (`@better-effect/test`) run by each runtime's own test runner. |
| Q-LT-11 | `api-extractor` 7.60.2 pins TypeScript 6.0.3 and `attw` core pins 5.6.1-rc. Do they read d.ts built by TS 7 with our features? | Test in S2; if not, check API shape from `tsc --declaration` output with a small script. | Replace one of them. |
| Q-LT-12 | Residual verification: 3 typescript-eslint strict rules not native in Rslint; the unicorn transitive licence audit; a full run on Node 24. | Do all three in the first spike pass; drop the 3 rules unless a typed lane exists anyway. | none |
| Q-LT-13 | New 29 Nov evening. `run` never throws (DL-27), so a result that is awaited and never checked loses a failure or a defect without any signal. Is `no-ignored-outcome` (row 11) an error for results of `run`, and a warning only for `settle`? | Kept at warn here (no decision). Recommended: error for `run` results, warn for `settle`. | Keep warn for both; `strict` raises it anyway. |
| Q-LT-14 | New 29 Nov evening. `no-result-in-factory` (row 19) told authors to throw for a failed build. Since DL-32 a `wire` build failure is typed. How does a factory state a typed build failure, and what does the rule flag then? | Take the spelling from the `wire` API spec once its propagation is done; until then the rule keeps flagging an op or a `Result` stored as a dependency, and the fix text names no spelling. | Drop the rule if the typed form makes the mistake impossible to write. |
| Q-LT-15 | Found in this pass, older than it, not changed. Row 21 `no-retry-if` bans the option name `retryIf`, but G1 and G2 list `retryIf(value)` (retry on a returned value, B-01) next to `retryOnError(tag)`, and the schedule spec has both options. Is row 21 wrong? | Row 21 left as carried from `lint.md`. Recommended: narrow it to "`retryIf` given an error predicate" or remove it. | Keep it and remove `retryIf` from the schedule spec. |
| Q-LT-16 | New 29 Nov evening. unicorn `prefer-error-is-error` needs `Error.isError`. Node ≥ 24 has it (DL-36), but do all targets of the runtime matrix? | Stay rejected until `phase3/runtime-compat-matrix.md` has a row for it with every target measured. | Adopt it for Node-only packages. |
| Q-LT-17 | New 29 Nov evening. G1 QG-04 names a new lint warning `no-op-in-public-signature`. It is not in this catalogue, and how a package "opts in" is not defined. Add it as row 56 in `recommended`? | Not added in this pass (outside its brief). Recommended: add it once the opt-in mechanism is named. | Leave QG-04 enforced by the eject test only. |
| Q-LT-18 | New 29 Nov evening. `no-top-level-await` (row 55): an own rule, or a `no-restricted-syntax` selector? And is the ban for our published packages only, or also a rule users can turn on? | Own rule, preset `internal` only; the dist scan is the authority. | A selector in the repo config and no catalogue row (the catalogue then has 59 rules). |
| Q-LT-19 | **Decided 30 Nov (DL-42, voice §6.1 RT-03; the voice session said Q-LT-13, which was already taken).** Is a duplication check part of the pre-flight command? | Yes: jscpd in `better-effect check` (step 5a). | — |
| ~~Q-LT-20~~ | **Closed 30 Nov (DL-70).** No sonarjs (SONAR Source-Available License); ESLint core `complexity` + `max-depth`; own `cognitive-complexity` rule later (LB-01) | — | — |
| ~~Q-LT-21~~ | **Closed 30 Nov (DL-71).** `minLines` 5, `minTokens` 50; no percentage gate; fail on any new clone in changed files against an ephemeral `origin/main` baseline | — | — |
| ~~Q-LT-22~~ | **Closed 1 Dec (DL-95).** `better-effect check --agent` flag only (no harness detection; the flag is renamed `check --format=agent` by DL-165, 2 Dec); `CHECK_DEFAULTS.agentBatchSize = 10`; a batch is the first 10 findings in sort order. |
| ~~Q-LT-23~~ | **Closed 1 Dec (DL-95).** Renames `no-duplicate-error-name`, `no-nonexhaustive-switch`, `no-name-class-mismatch`; `no-tag-on-data` stays; rows 10 and 58 both kept. |
| ~~Q-LT-24~~ | **Closed 1 Dec (DL-84).** By import: `transaction` / `withTransaction` from `@better-effect/sql-*`. Effect check (H11 §3): Effect retries a transaction only when the caller wraps the outermost transaction in a retry; the whole body and `COMMIT` rerun. |
| ~~Q-LT-25~~ | **Closed 1 Dec (DL-95).** `consistent-dep-names` → `no-conflicting-dep-names` error, `no-underscore-tag` error, `no-unused-deps` warn (strict: error), `no-traced-single-op` warn, `no-mixed-breakers` error. |
| ~~Q-LT-26~~ | **Closed 1 Dec (DL-95).** Per package (the `package.json` boundary). |
| ~~Q-LT-27~~ | **Closed 30 Nov (DL-72).** Yes: every current doc, history included; allow-list for third-party names and for identifiers waiting on Q-RP-01 | — | — |
| ~~Q-LT-28~~ | **Closed 1 Dec (DL-95).** Yes: transaction bodies must be marked `idempotent` (a deadlock retry reruns the whole body). |
| ~~Q-LT-29~~ | **Closed 1 Dec (DL-95).** `airlocks/react.ts`, with the other inbound recipes. |
| ~~Q-LT-30~~ | **Closed 1 Dec (DL-95).** `jscpd --min-lines 5 --min-tokens 50 --baseline-from-ref origin/main --fail-on-new-clones src`. |
| ~~Q-LT-31~~ | **Closed 1 Dec (DL-95).** Keep `max-wrapper-depth`; `airlock-transient-safe` → `no-unsafe-transient`. |
| ~~Q-LT-32~~ | **Closed 1 Dec (DL-88).** Keep `no-mixed-rate-limiters` (row 63, error, recommended) as its own rule. |
| ~~Q-P3-48~~ | **Closed 1 Dec (DL-85).** Drop `no-empty-catch`; borrow ESLint core `no-empty` with our fix note; `no-swallowed-abort` stays ours. |
| Q-LT-33 | New 1 Dec (raised by the text pass). Row 17 `no-escaping-lease-value` checks `lease.value`, which DL-110 removed (leases hand back the resource itself). Does the rule now flag an adopted resource that escapes its `await using lease` block, and does it keep its name? | Keep the row; flag a value returned by `lease.adopt(…)` that is stored or returned past the block; rename to `no-escaping-lease` |
| Q-LT-34 | New 1 Dec (raised by the text pass). DL-121 names `no-legacy-wire-tag` as an example of the migrate-preset warnings. One rule per compat piece, or one rule for every `@deprecated` Effect-legacy marker? | One rule, `no-effect-legacy`, keyed on the `@deprecated` text, with `no-legacy-wire-tag` as its first message |
| Q-LT-35 | New 1 Dec (raised by the text pass). DL-104 names `no-zod-classic-in-mini` but not its severity or presets. | error in `recommended` (it is a bundle-size bug with a mechanical fix) |
| Q-LT-36 | New 1 Dec, late (raised by the text pass H12). DL-138 says `id-length` applies to users "only in the polish loop/preset". Is that the polish loop of the `adopt` preset, or a separate preset? | The polish loop of the `adopt` preset; no new preset |

### 7.2 Spikes

| Id | What | Pass condition |
|---|---|---|
| S1 | Re-run the type-information probe (`sourceCode.parserServices` in a JS-plugin rule) on each Rslint release. Scratch repro: a rule reading `parserServices.program.getTypeChecker()`. | Plugin rule can call `getTypeAtLocation` on a node: L2 can be deleted. |
| S2 | Rslib build of one package, then publint, attw, api-extractor, size-limit on the output; check `development` export condition and source maps. | All four tools accept TS 7-built output. |
| S3 | A plugin rule with a `fix` applied by `rslint --fix`; `unicorn/prefer-abort-signal-timeout` as JS plugin on three snippets. | Fix applied and idempotent; rule fires on the documented pattern. |
| S4 | Run the whole toolchain on Node 24. | All steps pass. |
| S5 | Run built `dist` smoke scripts under Bun and Deno. | Exit code 0. |
| S6 | `no-instant-network-retry` on a sample: retries around `fetch`, around an airlock call, around a pure computation, with and without `delay` or `policy`. | Fires on the first two without a delay, never on the third, never when a delay or policy is given. |
| S7 | Generate the `core-mcwa-only` allow-list from the Minimum Common Web API index and run the rule on the core prototype. | The list is generated, not typed by hand; the prototype passes or each finding is a real Node-only use. |

## 8. Best practices and caveats (to discuss)

Each item states its source type.

1. **Pin Rslint and Rstest exactly.** Rslint is 0.10.1 and Rstest is 0.12.6 (1.0 in beta); both are MIT and active (published within the last month) but pre-1.0. Source type: verified with `npm view` (29 Nov 2026).
2. **Do not assume Rslint plugin rules see types.** The docs describe it, the installed 0.10.1 does not do it. Re-test every release; keep rules written against `parserServices` with a guard that skips when no program exists (S-lint-04). Source type: verified by running a spike, against the docs.
3. **Native rules cannot get agent-facing messages from the tool.** The message text is compiled into Rslint's binary; only the formatter can replace it. Keep the catalogue as the single source and fail the run if a rule has no entry. Source type: our analysis (consequence of the Rslint design), voice meta-rule.
4. **Reserved plugin prefixes.** `unicorn` and `@typescript-eslint` are built-in names in Rslint; a JS plugin with the same prefix is refused at config load ("collides with the built-in plugin"). Use `uni` for JS-loaded unicorn rules and never enable the same rule on both. Source type: verified by running a spike.
5. **`better-effect check` keeps `tsc` as the authority.** Rslint's `--type-check` skips file-less diagnostics and `allowDefaultProject`; keep `tsc --noEmit` for L0 and run Rslint lint-only in parallel. Source type: official docs (Rslint "Type Checking").
6. **Whole-program rules need a whole-program run.** `no-duplicate-error-name` and `suggest-extract` are unreliable in parallel, cached lint runs; L3 is the authority and the lint rule is editor feedback. Source type: `lint.md` S-lint-05 (Q-API-lint-05), our analysis.
7. **Agents silence lint.** Without a reason requirement on disable comments and a count of disables, a rule is only as strong as the agent's patience. `no-abusive-eslint-disable`, `-- reason`, and a disable count in the `better-effect check` summary are cheap. Source type: our analysis (QG-00).
8. **Borrowed thresholds are guesses until measured.** Start from the P95 of real code, never from defaults. Source type: our analysis.
9. **Node floor is Node 24** (the product floor too, decided by DL-36). size-limit (`^22.19 || ^24.5 || >=26`), changesets (`^22.11 || ^24 || >=26`), unicorn 80 (`>=22.13`) and Rstest (`>=22.12`) all accept 24; I tested only on 22.23.5. Source type: verified from `package.json` engines; not run on 24.
10. **attw is the least recently published tool (9 Jul) and pins an old TypeScript.** Keep it, but treat its failure on a TS 7-only construct as a tool limit to confirm, not as a package bug. Source type: verified with `npm view`.
11. **A rule is a net, not a proof.** Dynamic calls (an op stored in a map, `use` passed as a callback) escape syntax rules. The compiler and the tests stay the source of truth. Source type: `lint.md` §9 item 4.
12. **The rule count is a cost.** 67 rules each need a doc entry, a test file, an agent-guide row and a catalogue line; the catalogue generators make the last three automatic. Source type: our analysis (`lint.md` §9 item 7).
13. **Licence audit scope.** The ten direct tools and unicorn's direct dependencies are checked (MIT, ISC, Apache-2.0, BSD-2-Clause). Transitive dependencies of the toolchain are not audited yet; add a licence check to `better-effect check` for the repo's own dev dependencies if we publish a policy. Source type: verified with `npm view` (direct only).
14. **Clean room.** The rule messages and examples here are written in our own words; no Effect code or doc text is used, and the migration rules only match import specifiers and API names. Source type: project hard rule (ST-46).
15. **A rule named in the deviations table is not enforcement until it runs.** `explicit-scope-exit`, `no-instant-network-retry` and the pass-4 rules `no-underscore-tag`, `unwrap-at-edges`, `race-semantics` and the stricter `name-your-ops` and `no-unsafe-transient` are catalogued here but not written. Until each has a `RuleTester` file, the deviations audit marks its row "enforcement planned". Source type: own design rule (`phase3/effect-deviations.md` BP-02; DL-12, DL-26).
16. **Never throwing moves the risk to unchecked results.** With one runner that always resolves (DL-27), nothing crashes when an edge forgets to look at `kind`. `no-floating-op` and `no-ignored-outcome` are now the only guards, so their fixtures need the edge shapes (handlers, scripts, tests). Source type: own analysis of DL-27.
17. **Recipes in user code are harder to recognise than package imports.** Rules 30, 31 and 34 found their subject by an import from a package that depends on a library; a copied recipe can be renamed. Q-P3-15 and Q-P3-17 must be answered before these three rules can be trusted. Source type: own analysis (`phase3/recipes-plan.md` BP-04).
18. **Repo-only rules must not leak into user presets.** Top-level await and Node APIs are fine in an application; DL-36 and DL-37 constrain the packages we publish. A test should fail if `be.configs.recommended` ever contains a rule marked `I`. Source type: own analysis of DL-36 and DL-37.
19. **An explicit-option rule can be satisfied by pasting the default.** `explicit-scope-exit` makes the choice visible; it cannot make it right. The agent guide needs one sentence on when `join` is the right value. Source type: own analysis; industry experience with "explicit over implicit" lint rules.
20. **Check the licence before a rule set is named in a standard.** G8 EA-01 names a sonarjs rule; the package is LGPL-3.0-only and was already excluded here. A check cell in G8 should name a rule only after `npm view` has been run on its package. Source type: verified with `npm view` (30 Nov 2026); project licence rule.
21. **A batch of ten is a contract with the agent, so the order must be stable.** If two runs on the same tree show different batches, an agent can loop without progress. Sort by severity, file, line, and print the number left. Source type: user decision (DL-49); own analysis.
22. **A fix message that only repeats the problem fails the purpose.** The CI check can test that "Fix:" is present and not empty; whether the sentence says what to type needs a human or an agent review of the catalogue once. Source type: user decision (DL-49); own analysis.
23. **A duplication check finds copies, not disagreements.** jscpd reports two airlocks with the same retry numbers; it does not report two airlocks with different numbers that should have been one policy. `suggest-extract` and review cover that side. Source type: own analysis of DL-42; jscpd documentation (token-based detection).
24. **`unwrap` is safe only where a throw is the platform's contract.** A route handler, a query library's fetch function and a test all expect a rejection. Inside an op a throw is a defect. The rule draws that line by syntax, so helpers called from ops need review. Source type: user decision (DL-62); own analysis.
25. **A whole-program typed rule has no editor feedback.** `no-conflicting-dep-names` reports only in `better-effect check`. Keep the message long enough to act on without the editor: both locations and both types. Source type: own analysis of DL-47.
