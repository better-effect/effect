Follow-up of #2858 (DL-456, #2857), plan review round 1.

Base: dd1ded35e1870af1c2916e6449ae36d787c63de6

**Before RED** wait for {{issue:cache-output}} to correct the all-entry rewrite and #5174 to align the mapping. Refresh this plan against their merged output. The proof below simulates both edits. It does not change the baseline for AC 3 on its own.

## 🎯 What
Give nine lint messages one message id per location. Today each of them names two or more fixes in one text, joined by "and" or "for".

The nine messages become 24 messages. Eight ids stay with narrower text, 16 ids are new, and `effectDataShape` goes away.

## 🧠 Why
DL-456 item 3 requires a separate message id when the right edit depends on the location. #2858 made the wording actionable but left nine messages that still ask the reader to choose. The rules already have the information needed to make that choice.

A developer or agent should be able to apply the fix to the reported line without consulting another branch of the message.

## ✅ Acceptance criteria
1. **Given** `migrate-promise-interop.autoCallback`, `migrate-cache.autoCacheMember`, `migrate-time.autoClockMover`, `migrate-combinators.autoOp`, `migrate-tagged-error.autoErrorTagRead`, `migrate-gen.autoEffectType`, `no-ambient-clock.ambientClock`, `no-undisposed-handle.requireUsing` and `no-effect-data-shape.effectDataShape`, **when** a rule reports a location, **then** it reports the message id whose fix names the one action for that location.
2. **Given** each new message id, **when** the catalogue spec of #2858 runs, **then** the fix has one action, at least one code span and no "or".
3. **Given** existing callers, **when** the ids split, **then** rule detection, positions and autofix output stay unchanged.
4. **Given** the PR, **when** the full check `pnpm check` runs, **then** every gate passes.

Criteria 1 and 2 hold the wording that the `AC REWORD` comment agreed. Criterion 4 only got its "when".

### Scenario, expected result and evidence

All passing results below refer to the director's scratch patches on the Base above. The draft PR contains RED work only.

| AC | User scenario | Expected result | Evidence |
|---|---|---|---|
| 1 | A developer invalidates one key, a keyless memo or the whole cache through `Cache` or `Cache as C`. | At the call, the fix shows exactly `cache.invalidate(key)`, `cache.invalidate()` or `cache.invalidateAll()`, respectively. | T1 cache specs, T2 catalogue pins, T3 [MPL-10] on both spellings. All passed. |
| 1 | A developer acquires a permit or a lease in an op. | A permit gets `using` and a lease gets `await using`. | T1 cases including [MPL-03] and [MPL-04] in the passing lint project. T1 covers all nine rules. |
| 2 | An agent follows the catalogue action. | One applicable edit with code and no alternative. The guide link comes last for migration rules. | [MPL-01] pins all 24 rows. [FF-27] and [FF-33] passed. The CLI fixture checks actual memo receiver types. |
| 3 | A user migrates a project after the two cache prerequisites. | Existing detections, coordinates and edits stay fixed. An aliased all-entry report resolves to `Cache.invalidateAll`. Unknown members cannot select an inherited object. | Two-host T1 tests including [MPL-08] and [MPL-09], site keys and [MPL-10] passed, including type-checking before repair. |
| 4 | A maintainer runs `pnpm check`. | Every gate passes. | [TI-08], the lint and CLI projects, and changed-lint passed on the patch. Full gates and generated docs remain to be verified on the PR. |

## 🧾 The ids and the texts
"kept" means that the id exists today. The `what` of a kept or new migrate id is the `what` of today, unless the table gives another one.

| Rule | Id | Reported for | `what` | `fix` |
|---|---|---|---|---|
| `migrate-promise-interop` | `autoCallback` (kept) | each resume is `Effect.succeed` | as today | Write `` `new Promise((resolve) => { ... })` `` in an `` `airlock` `` and call `` `resolve(value)` `` where the callback resumes; see `` `#promise-interop` `` |
| | `autoCallbackFailure` | at least one resume is `Effect.fail` | as today | Write `` `new Promise((resolve, reject) => { ... })` `` in an `` `airlock` ``, call `` `reject(error)` `` where the callback fails and return that error from `` `classify` ``; see `` `#promise-interop` `` |
| | `autoCallbackDefect` | a resume is `Effect.die`, none is `Effect.fail` | as today | Write `` `new Promise((resolve, reject) => { ... })` `` in an `` `airlock` ``, call `` `reject(cause)` `` where the callback dies and rethrow it in `` `classify` ``; see `` `#promise-interop` `` |
| `migrate-cache` | `autoCacheMember` (kept) | `Cache.invalidate` with a retained key | as today | Call `` `cache.invalidate(key)` ``; see `` `#cache-memo` `` |
| | `autoCacheKeyless` | `Cache.invalidate` when the replacement drops the key | as today | Call `` `cache.invalidate()` ``; see `` `#cache-memo` `` |
| | `autoCacheClear` | `Cache.invalidateAll` | as today | Call `` `cache.invalidateAll()` ``; see `` `#cache-memo` `` |
| `migrate-time` | `autoClockMover` (kept) | `TestClock.adjust` | as today | Write `` `await clock.advance(ms)` ``; see `` `#time` `` |
| | `autoClockSet` | `TestClock.setTime` | as today | Write `` `await clock.setTime(time)` ``; see `` `#time` `` |
| `migrate-combinators` | `autoOp` (kept) | `Effect.succeed`, `Effect.sync` | A standalone value is an op | Write `` `op('loadLimit')(async () => value)` ``; see `` `#combinators` `` |
| | `autoOpFailure` | `Effect.fail` | A standalone failure is an op | Write `` `op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))` ``; see `` `#combinators` `` |
| | `autoOpDefect` | `Effect.die` | A standalone defect is an op | Write `` `op('stopOnBadConfig')(async () => { throw e; })` ``; see `` `#combinators` `` |
| `migrate-tagged-error` | `autoErrorTagRead` (kept) | a comparison of `_tag` | as today | Compare `` `name` `` in place of `` `_tag` ``, as in `` `e.name === 'Name'` ``; see `` `#tagged-errors` `` |
| | `autoErrorTagSwitch` | a `switch` on `_tag` | as today | Switch on `` `name` `` in place of `` `_tag` ``, as in `` `switch (e.name)` ``; see `` `#tagged-errors` `` |
| `migrate-gen` | `autoEffectType` (kept) | `Effect.Effect` | as today | Replace the Effect type with `` `Op<A, E, R>` ``; see `` `#generators` `` |
| | `autoValueType` | `Effect.Success` | The Effect success type has a counterpart | Replace it with `` `ValueOf<typeof job>` ``; see `` `#generators` `` |
| | `autoErrorType` | `Effect.Error` | The Effect error type has a counterpart | Replace it with `` `ErrorOf<typeof job>` ``; see `` `#generators` `` |
| | `autoDepsType` | `Effect.Services` | The Effect services type has a counterpart | Replace it with `` `Deps<typeof job>` ``; see `` `#generators` `` |
| `no-ambient-clock` | `ambientClock` (kept) | `Date.now`, `new Date` | `` `Date.now` `` and `` `new Date` `` inside an op cannot be controlled in tests | Read the time with `` `now()` `` from the op context |
| | `ambientTimer` | `setTimeout`, `setInterval` | `` `setTimeout` `` and `` `setInterval` `` inside an op cannot be controlled in tests | Replace the timer with `` `await sleep(ms)` `` from the op context |
| | `ambientRandom` | `Math.random` | `` `Math.random` `` inside an op cannot be controlled in tests | Replace `` `Math.random()` `` with `` `random()` `` from the op context |
| `no-undisposed-handle` | `requireUsing` (kept) | a permit | A permit is bound with `` `const` ``, so it is never released | Declare it with `` `using` ``, as in `` `using x = ...` `` |
| | `requireAwaitUsing` | a resource or a lease | A resource or lease is bound with `` `const` ``, so it is never released | Declare it with `` `await using` ``, as in `` `await using x = ...` `` |
| `no-effect-data-shape` | `optionDataShape` | the tags `Some`, `None` | An object or comparison uses the Effect Option shape (`` `_tag` `` of `` `'Some'` `` or `` `'None'` ``), but better-effect uses plain data | Use `` `T \| undefined` `` for the value that can be missing |
| | `resultDataShape` | the tags `Left`, `Right`, `Success`, `Failure` | An object or comparison uses an Effect outcome shape (`` `_tag` `` of `` `'Left'` ``, `` `'Right'` ``, `` `'Success'` `` or `` `'Failure'` ``), but better-effect uses plain data | Use a `` `Result` ``, built with `` `ok(value)` `` and `` `err(error)` `` |

The ids `ambientUUID` and `ambientRandomBytes` of `no-ambient-clock` came with #4508. They keep their ids and texts.

Why an agent reads each new name correctly: the prefix `auto` marks a migrate message with an automatic fix, as in the rest of the catalogue, and the last word names the location (`Failure`, `Defect`, `Keyless`, `Clear` for all entries, `Set`, `Switch`, `ValueType`). `requireAwaitUsing` is the keyword that the fix writes. `optionDataShape` and `resultDataShape` name the Effect type that the code copies.

### Settled points
DL-230 fixes the memo method name. DL-456 items 2 and 3 require the action to fit the call. `autoCacheClear` is the diagnostic id already on the branch. The method is always `invalidateAll()`, with no alias.
- **The `{ kind }` advice leaves `no-effect-data-shape`.** The rule sees only the tag, so it cannot tell a variant of the project from an Effect shape. The option `allowTags` exempts a tag of the project. `no-tag-on-data` gives the `kind` advice, #4446 restores it in the guide.
- **`effectDataShape` has no alias.** `ai-sdlc/repository/knowledge/scope.md` allows the break.
- **A callback with both `fail` and `die`** reports `autoCallbackFailure`. The automatic fix writes both branches.
- **A declaration with several declarators** still gives one report. The id comes from its first acquisition.
- **Keyless memo.** Use the same keyless and inert-key decisions as the automatic fix. The zero-parameter lookup in S-cache-02 takes no argument for invalidation. An effectful key that cannot be dropped keeps `fallbackCacheMember` and no edit. Scope for `autoCacheGet` stays unchanged.
- **Authority for AC 1 and 3.** See `packages/cache/etc/cache.api.md` under `Memoized` and `docs/specs/api-spec-all.md` under the handle signature and S-cache-01, 02, 09, 10 and 20. The legacy `clear` prose in S-cache-09/10 cannot add a method excluded by DL-230. Generation and store semantics stay with the cache implementation. #5174 covers migration text and behaviour statements. The executable rewrite is hard-coded separately.
- **The site key of `Cache.invalidateAll`:** the codemod report falls back to the new `MESSAGE_KEYS` entry when the source text gives no key, for example for an aliased import. That line then names `Cache.invalidateAll` where it named `Cache.invalidate`. The rewritten code does not change.

## 📦 Public API & types · ⚙️ Runtime & behaviour · 📚 Docs & migration
No public type changes. `MESSAGE_KEYS` is an export of the internal entry, it keeps its type and gets four entries. No changeset, as in #2858 (DL-173). Lint message ids and texts change. The generated rules page and the migration guide change with the catalogue.

## 🔍 Lint & CLI
Each rule branch picks the id from data it already reads: the matched member, the resume calls, the parent of the read, the source of the ambient call, the kind of the handle or the tag.

## 🚫 Out of scope
New matchers, changes to supported fixes and other messages. #4511 covers bare named calls imported from a subpath. The single-class exhaustive switch is tracked separately in {{issue:single-switch}}. The exact texts for `new Date` and `setInterval` (#4446).

## 🛠️ How
Each file has its own heading and its own "What". The files of one group share the other five answers, which stand in the 5W1H block of the group.

### Backbone
None. Tests name message ids as strings and require no new public type. Check RED compilation on the repaired Base. RED commits no stub and no `src` file.

New declarations that GREEN adds, all inside `packages/lint/src` and not exported from the package:
- `type ComparedRead = 'comparison' | 'switch'` and `comparedReadOf(member: NodeRecord): ComparedRead | undefined`
- `type CallbackOutcome = 'value' | 'failure' | 'defect'`, the text variant of `CallbackResult` gets `readonly outcome: CallbackOutcome`
- `interface TypeRename`, `interface Mover` and `interface CacheEdit`, each private to its file

The only caller consuming `CallbackResult` is `packages/lint/src/rules/migrate-promise-interop.ts`. Its success variant moves from `{ readonly text: string }` to `{ readonly text: string; readonly outcome: CallbackOutcome }` in one GREEN commit. The problem variant stays unchanged.

### What is already on the branch

Keep the RED edits of `ed1c9112c`, `25e09daed` and `288cd2e27` on PR #4480. Make only the remaining edits marked **RED now** below. For the two existing all-entry output assertions in the characterization file and the combined case in the cache rule file, keep the repaired main outputs and this branch's split ids. Recheck these anchors on the new Base before RED starts. A stale `.clear()` assertion must never be restored. All test and test-support changes belong to RED. Test review freezes them before GREEN starts.

### Test files (RED), group T1: the specs of the nine rules

5W1H of the group:
- Who: RED, test review.
- What: the line under each file. Compare every existing input, output and coordinate against main after the prerequisites. Preserve them all.
- Where: project `lint`, test files.
- When: after the cache dependencies. #2858 is merged.
- Why: AC 1 and AC 3, DL-456 item 3. For `no-undisposed-handle.spec.ts` also AC 4 and DL-69.
- How: a case with several reports keeps the old id at each location that keeps it. The label `[regression]` leaves each title whose case fails at RED. Then run `pnpm nx run lint:test`.

### packages/lint/test/rules/no-undisposed-handle.spec.ts
**RED now.** The harness call that starts with `runRuleCases(RULE_ID, registered,` gets the literal `'no-undisposed-handle'` as its first argument:

```ts
runRuleCases(
  'no-undisposed-handle',
  registered,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
```

`harnessId` of `tools/scripts/test-id-harness.ts` reads only a string literal, so `[TI-08]` found no test for the rule after the constants case went away. `RULE_ID` stays for its other uses. Keep both hosts and every case. The constants case stays deleted.

On the branch: the helpers `fixed` and `reportOnly` take the expected id, the resource and lease cases expect `requireAwaitUsing`, the permit cases keep `requireUsing`, new cases `[MPL-03]` and `[MPL-04]`.

### packages/lint/test/rules/migrate-promise-interop.spec.ts
On the branch: the callback with fail resumes expects `autoCallbackFailure`, the resume with die expects `autoCallbackDefect`, new case `[MPL-02]`.

### packages/lint/test/rules/migrate-cache.spec.ts
On the branch: the `invalidateAll` report expects `autoCacheClear`.

### packages/lint/test/rules/migrate-cache-characterization-reads.spec.ts
On the branch the two `Cache.invalidateAll(cache)` cases expect `autoCacheClear`. **RED now.** In the case with `lookup: () => fetchAll()` followed by `Cache.invalidate(cache, key)`, keep `autoMemo` first and replace only the second id with `autoCacheKeyless`. Keep `cache.invalidate()` and keep the ordinary keyed case on `autoCacheMember`. Wrong arity stays manual.

### packages/lint/test/rules/migrate-cache-keyless-lookups.spec.ts
**RED now.** In [T-1335] for a yield of `Cache.make` with a zero-argument lookup, expect `reportAt('autoCacheKeyless', 4, 3)` between the same `autoMemo` and `autoCacheGet`. Preserve the empty argument list and both hosts.

### packages/lint/test/rules/migrate-combinators.spec.ts
On the branch: the `fail` cases expect `autoOpFailure`, the `die` case expects `autoOpDefect`.

### packages/lint/test/rules/migrate-gen.spec.ts
On the branch: `Success`, `Error` and `Services` expect `autoValueType`, `autoErrorType` and `autoDepsType`.

**RED now.** Add [MPL-08] to `valid` with the Effect import and five distinct aliases for `Effect.constructor`, `Effect.toString`, `Effect.__proto__`, `Effect.valueOf`, `Effect.unrelated`. Neither host may throw, report or rewrite. Keep the four known type outputs.

### packages/lint/test/rules/migrate-literal-use-readers.spec.ts
On the branch: the `setTime` case expects `autoClockSet`, the three `no-undisposed-handle` cases expect `requireAwaitUsing`.

### packages/lint/test/rules/migrate-tagged-error.spec.ts
On the branch: the switch in an `instanceof` branch expects `autoErrorTagSwitch`, new case `[MPL-06]`.

### packages/lint/test/rules/migrate-tagged-error-alias-switch.spec.ts
On the branch: the `[T-1596]` switch case and `[XSB-15]` expect `autoErrorTagSwitch`.

### packages/lint/test/rules/migrate-tagged-error-handlers.spec.ts
On the branch: `[TEH-03]` expects `autoErrorTagSwitch`.

### packages/lint/test/rules/migrate-tagged-error-switch-default.spec.ts
On the branch: `[MSD-01]` to `[MSD-06]` and `[MSD-09]` to `[MSD-13]` expect `autoErrorTagSwitch`.

### packages/lint/test/rules/migrate-time-characterization-test-clock-ops.spec.ts
On the branch: each `setTime` report expects `autoClockSet`.

### packages/lint/test/rules/migrate-time-test-clock.spec.ts
On the branch each `setTime` report expects `autoClockSet`.

**RED now.** Add [MPL-09] with the existing header, `const clock = fakeClock({ now: NOW_MS });` and `const t = op()(async ({ use }) => {`. Put one `  await use(TestClock.constructor(1));` per line, substituting each of the five names in [MPL-08] in order, then close the op. Expect exactly five `fallbackClock` reports at column 13 on lines 4–8, `output: null`, on both hosts. Preserve the mixed `advance` and `setTime` case.

### packages/lint/test/rules/no-ambient-clock.spec.ts
On the branch: a `Math.random` report expects `ambientRandom` and a timer report expects `ambientTimer`, new case `[MPL-05]`.

### packages/lint/test/rules/no-effect-data-shape.spec.ts
On the branch: each position has its id by tag, new case `[MPL-07]`, the case that only repeated two exported constants is gone.

### packages/lint/test/rules/tag-key-reuse-data-shape.spec.ts
On the branch: the `[T-1385]` data shape cases expect `optionDataShape` or `resultDataShape` by tag.

### packages/lint/test/editor-tooling-native.spec.ts
On the branch: `[ETN-05]` expects `ambientRandom`, `[ETN-06]` expects `ambientTimer`.

### Test files (RED), group T2: the catalogue, the site keys and the site cases

5W1H of the group:
- Who: RED, test review.
- What: the line under each file.
- Where: projects `lint` and `tools-repo-checks`, test files.
- When: in the same RED push as group T1.
- Why: AC 1, AC 2 and AC 3, DL-456, DL-97 for `[FF-33]`.
- How: make the edits, then run `pnpm nx run lint:test`, `pnpm nx run tools-repo-checks:test` and the [TI-08] case of `tools/scripts/test/check-test-ids.spec.ts`.

### packages/lint/test/hostile-variants.spec.ts
**RED now.** The record `REPORTED_IN_A_TYPE` gets three rows beside `'migrate-gen/autoEffectType'`:

```ts
'migrate-gen/autoDepsType': ['autoDepsType'],
'migrate-gen/autoErrorType': ['autoErrorType'],
'migrate-gen/autoValueType': ['autoValueType'],
```

`[HOS-05]` hides the import behind a parameter. A parameter hides a value and leaves a type reference visible, so each of the three type samples of `packages/lint/test/support/site-cases-cache-to-imports.ts` keeps its one report. Keep the row of `autoEffectType` and every other row.

### packages/tools/repo-checks/test/lint/catalogue-fix-format-repo.spec.ts
**RED now.** The title of `[FF-33]` says "the rewritten fix messages" in place of "the four rewritten fix messages". The assertions stay.

On the branch: `[FF-33]` expects `op('loadLimit')` in `autoOp`, `op<{ errors: E }>('rejectOrder')` in `autoOpFailure` and `op('stopOnBadConfig')` in `autoOpDefect`.

### packages/lint/test/message-per-location.spec.ts (new)
**RED now.** Amend the new branch file before the next freeze. In [MPL-01] retain the keyed row, add the keyless row and correct the all-entry row. These are the exact three cache tuples among 24 messages.

```ts
  ['migrate-cache', 'autoCacheMember', CACHE, 'Call `cache.invalidate(key)`; see `#cache-memo`'],
  ['migrate-cache', 'autoCacheKeyless', CACHE, 'Call `cache.invalidate()`; see `#cache-memo`'],
  ['migrate-cache', 'autoCacheClear', CACHE, 'Call `cache.invalidateAll()`; see `#cache-memo`'],
```

Keep [MPL-2922-01] checking the removal of `effectDataShape`.

### packages/lint/test/catalogue-contracts.spec.ts
On the branch: the ids of `migrate-tagged-error` hold `autoErrorTagSwitch`, the pinned `autoErrorTagRead` has its new `fix`, and the ids of `migrate-cache` hold `autoCacheClear`. **RED now.** In [T-1317] insert `autoCacheKeyless` between `autoCacheGet` and `autoCacheMember`. Preserve the #5316 `no-comments` assertions.

### packages/lint/test/support/catalogue-message-contracts-a.ts
On the branch: the `no-ambient-clock` row has the new `ambientClock` text, `ambientTimer` and `ambientRandom`, beside the two crypto ids. Preserve #5316 in the `no-comments` contract.

### packages/lint/test/site-keys.spec.ts
On the branch: `EXPECTED_MESSAGE_KEYS` of `[MS-05]` holds `migrate-cache/autoCacheClear` with `Cache.invalidateAll`, `migrate-tagged-error/autoErrorTagSwitch` with `Data.TaggedError` and `migrate-time/autoClockSet` with `TestClock`. **RED now.** Insert `['migrate-cache/autoCacheKeyless', 'Cache.invalidate']` between the get and member entries in the sorted list.

### packages/lint/test/support/site-cases-cache-to-imports.ts
On the branch: cases for `autoCacheClear`, `autoOpFailure`, `autoOpDefect`, `autoValueType`, `autoErrorType` and `autoDepsType`.

**RED now.** Add the `migrate-cache/autoCacheKeyless` site beside `autoCacheClear`. Use `import { Cache as C } from 'effect';`, then `const c = memo(() => fetchAll());` and `C.invalidate(c, 'a');` on separate lines. This exercises the fallback key even without the literal module name.

### packages/lint/test/support/site-cases-logging-to-services.ts
On the branch: cases for `autoCallback`, `autoCallbackFailure` and `autoCallbackDefect`.

### packages/lint/test/support/site-cases-tagged-error-to-schema.ts
On the branch: cases for `autoErrorTagSwitch` and `autoClockSet`.

### Test files (RED), group T3

### packages/cli/test/codemod-message-per-location.spec.ts (new)

**RED now.** RED and test review own [MPL-10] in the CLI project, alongside T1 and T2 before the freeze. This proves AC 1 and 3 at the consumer of the ids. `packages/cli/src/codemod-rules.ts` resolves source keys before the fallback map, except for explicit winners. `packages/cli/src/codemod.ts` includes the id and key in its applied-site identity.

Use the real plugin and the seven inputs below. Assert the ordered non-import applied drafts, including each id, rule, file, line, column and key. Positions are those of the codemod pass after import processing. Both callbacks also report a nested combinator. Keep those drafts even when the outer edit supplies the final text. Assert emitted code and a clean TypeScript check before any repair. The old ids must fail, even with the output repair already present. Run `pnpm nx run cli:test`. The usual test discovery includes this file.

<details>
<summary>Verified [MPL-10] fixture and complete assertion table</summary>

```ts
import { createRequire } from 'node:module';
import { afterAll, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const cacheSource = (name: string): string => [
  name === 'Cache' ? "import { Cache } from 'effect';" : "import { Cache as C } from 'effect';",
  "import { memo } from '@better-effect/cache';",
  "import type { Op } from '@better-effect/core';",
  'declare const load: (id: string) => Op<number>;',
  'const users = memo((id: string) => load(id));',
  "const profile = memo(() => load('me'));",
  `${name}.invalidate(users, 'a');`,
  `${name}.invalidate(profile, 'active');`,
  `${name}.invalidateAll(users);`,
  '',
].join('\n');

const samples = {
  'src/direct.ts': cacheSource('Cache'),
  'src/alias.ts': cacheSource('C'),
  'src/types.ts': [
    "import { Effect } from 'effect';",
    "import type { Op, ValueOf, ErrorOf, Deps } from '@better-effect/core';",
    'declare const job: Op<number>;',
    'export type A = Effect.Success<typeof job>;',
    'export type E = Effect.Error<typeof job>;',
    'export type R = Effect.Services<typeof job>;',
    '',
  ].join('\n'),
  'src/time.ts': [
    "import { TestClock } from 'effect';",
    "import { op } from '@better-effect/core';",
    "import { fakeClock } from '@better-effect/test';",
    'const clock = fakeClock({ now: 0 });',
    "export const tick = op('tick')(async ({ use }) => {",
    '  await use(TestClock.setTime(1));',
    '});',
    '',
  ].join('\n'),
  'src/tag.ts': [
    "import { NamedError } from '@better-effect/core';",
    "class Gone extends NamedError('Gone') {}",
    "class Busy extends NamedError('Busy') {}",
    'export function pick(e: Gone | Busy) {',
    "  switch (e._tag) { case 'Gone': return 1; case 'Busy': return 2; }",
    '}',
    '',
  ].join('\n'),
  'src/ops.ts': [
    "import { Effect } from 'effect';",
    "import { NamedError } from '@better-effect/core';",
    "class Gone extends NamedError('Gone') {}",
    'export const rejectOrder = Effect.fail(new Gone());',
    "export const stopOnBadConfig = Effect.die(new Error('bad'));",
    '',
  ].join('\n'),
  'src/resume.ts': [
    "import { Effect } from 'effect';",
    "import { NamedError } from '@better-effect/core';",
    "class Gone extends NamedError('Gone') {}",
    'export const rejected = Effect.callback<number>((resume) => {',
    '  resume(Effect.fail(new Gone()));',
    '});',
    'export const crashed = Effect.callback<number>((resume) => {',
    "  resume(Effect.die(new Error('bad')));",
    '});',
    '',
  ].join('\n'),
};

it(
  '[MPL-10] the codemod records the split sites and emits typed code before repair',
  async () => {
    const dir = await makeProject({ ...samples, 'package.json': '{"type":"module"}' });
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const files = Object.keys(samples).toSorted();
    const options = { cwd: dir, files, plugin: await loadRealPlugin() };
    const result = await valueOfOp(runCodemod(options, realPorts));
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    const texts = await Promise.all(files.map(async (file) => readFileText(dir, file)));
    const sites = (result.applied ?? []).filter(({ rule }) => rule !== 'migrate-imports')
      .map(({ file, rule, messageID, key, line, column }) => [file, rule, messageID, key, line, column]);
    expect(texts[3]).toContain("reject(new Error('bad'))");
    expect(checked.code).toBe(0);
    expect({ sites, texts, errors: result.errors, tsc: checked.stdout + checked.stderr }).toStrictEqual({
      sites: [
        ...['src/alias.ts', 'src/direct.ts'].flatMap((file) => [
          [file, 'migrate-cache', 'autoCacheMember', 'Cache.invalidate', 6, 1],
          [file, 'migrate-cache', 'autoCacheKeyless', 'Cache.invalidate', 7, 1],
          [file, 'migrate-cache', 'autoCacheClear', 'Cache.invalidateAll', 8, 1],
        ]),
        ['src/ops.ts', 'migrate-combinators', 'autoOpFailure', 'Effect.fail', 3, 28],
        ['src/ops.ts', 'migrate-combinators', 'autoOpDefect', 'Effect.die', 4, 32],
        ['src/resume.ts', 'migrate-promise-interop', 'autoCallbackFailure', 'Effect.callback', 3, 25],
        ['src/resume.ts', 'migrate-combinators', 'autoOpFailure', 'Effect.fail', 4, 10],
        ['src/resume.ts', 'migrate-promise-interop', 'autoCallbackDefect', 'Effect.callback', 6, 24],
        ['src/resume.ts', 'migrate-combinators', 'autoOpDefect', 'Effect.die', 7, 10],
        ['src/tag.ts', 'migrate-tagged-error', 'autoErrorTagSwitch', 'Data.TaggedError', 5, 13],
        ['src/time.ts', 'migrate-time', 'autoClockSet', 'TestClock', 5, 9],
        ['src/types.ts', 'migrate-gen', 'autoValueType', 'Effect.Success', 3, 17],
        ['src/types.ts', 'migrate-gen', 'autoErrorType', 'Effect.Error', 4, 17],
        ['src/types.ts', 'migrate-gen', 'autoDepsType', 'Effect.Services', 5, 17],
      ],
      texts: [
        expect.stringContaining("users.invalidate('a');\nprofile.invalidate();\nusers.invalidateAll();"),
        expect.stringContaining("users.invalidate('a');\nprofile.invalidate();\nusers.invalidateAll();"),
        expect.stringContaining("op<{ errors: Gone }>('rejectOrder')(async ({ fail }) => fail(new Gone()));\nexport const stopOnBadConfig = op('stopOnBadConfig')(async () => { throw new Error('bad'); });"),
        expect.stringContaining('reject(new Gone())'),
        expect.stringContaining('switch (e.name)'),
        expect.stringContaining('await clock.setTime(1);'),
        expect.stringContaining('ValueOf<typeof job>;\nexport type E = ErrorOf<typeof job>;\nexport type R = Deps<typeof job>;'),
      ],
      errors: [],
      tsc: '',
    });
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
```

</details>

### Source files (GREEN), group S1: the catalogue and the site keys

5W1H of the group:
- Who: GREEN, code review.
- What: the texts of the table above, letter for letter.
- Where: project `lint`, no new import. `packages/lint/src/catalogue/rows.ts` only joins the rows and does not change.
- When: after `RED-SHA`, in one commit with group S2, because a rule and its messages must match.
- Why: AC 1 and AC 2, DL-456. For the doc blocks of `site-keys.ts`: AC 4.
- How: edit the rows, then run `pnpm nx run lint:test` and `pnpm nx run tools-repo-checks:test`.

### packages/lint/src/catalogue/rows/enforce/resources.ts
In the row `no-ambient-clock`: the new text of `ambientClock`, and new `ambientTimer` and `ambientRandom`. `ambientUUID`, `ambientRandomBytes`, `useNow` and `useRandom` stay as they are. In the row `no-undisposed-handle`: the new text of `requireUsing`, and new `requireAwaitUsing`.

### packages/lint/src/catalogue/rows/enforce/ops-and-imports.ts
In the row `no-effect-data-shape`: `optionDataShape` and `resultDataShape` replace `effectDataShape`.

### packages/lint/src/catalogue/rows/migrate/running.ts
Update the fixes for `autoCallback` and `autoCacheMember`. Add `autoCallbackFailure`, `autoCallbackDefect`, `autoCacheKeyless` and `autoCacheClear`. All three cache actions use the same `what` from [MPL-01].

### packages/lint/src/catalogue/rows/migrate/composition.ts
Update `autoOp` and `autoClockMover`. Add `autoOpFailure`, `autoOpDefect`, `autoClockSet`. Carry over two parts of today's text: `clock.setTime(time)` goes into `autoClockSet`, and `op<{ errors: E }>('rejectOrder')` goes into `autoOpFailure`.

### packages/lint/src/catalogue/rows/migrate/source-forms.ts
Update the fixes for `autoErrorTagRead` and `autoEffectType`. Add `autoErrorTagSwitch`, `autoValueType`, `autoErrorType`, `autoDepsType`.

### packages/lint/src/mapping/site-keys.ts
Two edits:
1. Four new entries in `MESSAGE_KEYS`, as in [MS-05]. Map `autoCacheKeyless` to `Cache.invalidate` and `autoCacheClear` to `Cache.invalidateAll` under `migrate-cache`. Keep `MESSAGE_KEY_WINS` unchanged.
2. Delete the `/** */` block above `MESSAGE_KEYS` and the one above `MESSAGE_KEY_WINS`. `changed-lint` reports both with `see-link-resolves`, because their `@see` pages do not exist. Both names are exports of the internal entry only (`packages/lint/src/internal/index.ts`). They are not in `packages/lint/etc/lint.api.md`, so no doc page is generated for them and the API doc gate does not ask for a block. `PLUGIN_PREFIX` of the same entry has no block either.

### Source files (GREEN), group S2: the rules

5W1H of the group:
- Who: GREEN, code review.
- What: the line under each file.
- Where: project `lint`, one new type import, `CallbackOutcome`.
- When: with group S1.
- Why: AC 1 and AC 3, PC-050, PC-121.
- How:
  1. **A forgotten id in `NAMED_OP_MESSAGES` changes the output:** without `autoOpFailure` and `autoOpDefect` the automatic fix writes `op()` in place of `op('rejectOrder')`, with no type error. The `output` of the `fail` and `die` cases guards this.
  2. **Keep `comparesLiteral` as its own function.** With its code inside `comparedReadOf`, `changed-lint` reported complexity 11 of at most 10.
  3. **Freeze each nested record** of `MOVER_OF` and `TYPE_NAMES` with its own `Object.freeze`.
  4. Run `pnpm nx run lint:test`, `pnpm nx run lint:typecheck`, `pnpm nx run cli:test` and `pnpm nx run tools:changed-lint`.

### packages/lint/src/rules/migrate-promise-interop/callback.ts
Add `CallbackOutcome`. The function `outcomeOf(scan)` returns `'failure'` when `scan.tags` holds a class, else `'defect'` when `scan.usesReject`, else `'value'`. The function `callbackReplacement` returns it as `outcome`.

### packages/lint/src/rules/migrate-promise-interop.ts
Map `CallbackOutcome` to the corresponding id in the frozen `CALLBACK_MESSAGES` record. Read it in `checkCallback` when reporting.

### packages/lint/src/rules/migrate-cache/cache-use.ts
Return a private `CacheEdit | undefined` from both `keyedReplacement` and `memberReplacement` in place of `string | undefined`. No stub is needed because the only consumers are these helpers and `migrateCall` in this file. Pair a readonly `text` with a readonly `messageId`. Use the existing `keyless` boolean once for both the empty key text and the id. Never infer the id from the finished string.

| Existing branch | Id | Edit after the prerequisite |
|---|---|---|
| get | `autoCacheGet` | Same receiver call with the original key handling |
| invalidate, key retained | `autoCacheMember` | `receiver.invalidate(key)` |
| invalidate, inert key dropped | `autoCacheKeyless` | `receiver.invalidate()` |
| invalidateAll, exactly one receiver | `autoCacheClear` | `receiver.invalidateAll()` |
| unsupported call, wrong arity, spread or unsafe key drop | `fallbackCacheMember` | No fix |

Keep the early returns. For a successful edit `migrateCall` passes `replacement.messageId` to the report and `replacement.text` to `replaceFix`. Keep the original node, precedence handling and range. The mapping entry and [FM-08] belong to #5174.

### packages/lint/src/rules/migrate-time/clock-use.ts
In `moverMember` first require the resolved TestClock binding, then return `Object.hasOwn(MOVER_OF, use.member) ? use.member : undefined`. Both `isMoverCall` and `siteOf` use this gate before any indexing. Preserve the undefined check on the own entry. An unknown member reaches `memberPlan` in `packages/lint/src/rules/migrate-time.ts` exactly once for `fallbackClock`, with no edit. Keep shared fixes and grouping intact.

`MOVER_OF` holds `{ method, messageId }`: `adjust` has the method `advance` and the id `autoClockMover`, and `setTime` has the method `setTime` and the id `autoClockSet`. `MoverSite` gets `messageId`, `siteOf` fills it, and the plan in `planMovers` uses it. Keep the file within the 400-line limit of [CK-03].

### packages/lint/src/rules/migrate-combinators/plans.ts
`planFail` reports `autoOpFailure`. The planner of `die` reports `autoOpDefect`.

### packages/lint/src/rules/migrate-combinators.ts
The set `NAMED_OP_MESSAGES` (`autoBody`, `autoOp`, `autoOpFailure`, `autoOpDefect`) replaces the comparison with two ids in `namedOp`.

### packages/lint/src/kit/failure-provenance.ts
`comparedReadOf` distinguishes a switch from a comparison. Keep the comparison logic in the private `comparesLiteral(parent, self)`. The existing `isComparedRead` returns `comparedReadOf(member) !== undefined`.

### packages/lint/src/rules/migrate-tagged-error.ts
Reads `comparedReadOf` and reports `autoErrorTagSwitch` for `'switch'`, else `autoErrorTagRead`, in both report branches.

### packages/lint/src/rules/migrate-gen.ts
`TYPE_NAMES` holds `{ name, messageId }`. After the `TSTypeReference` parent check, return if `used?.module !== 'Effect' || !Object.hasOwn(TYPE_NAMES, used.member)`. Only then read `TYPE_NAMES[used.member]`, keep the undefined guard and report `replacement.messageId` with the original range replaced by `replacement.name`. Other members get no report.

### packages/lint/src/rules/no-ambient-clock.ts
The frozen record `AMBIENT_MESSAGES` from `AmbientSource` to the id replaces the function `messageIdOf`. It has all seven sources: `crypto.randomUUID` keeps `ambientUUID`, and `crypto.getRandomValues` keeps `ambientRandomBytes`. The suggestions `useNow` and `useRandom` stay.

### packages/lint/src/rules/no-undisposed-handle.ts
The first defined keyword of the declarators picks `requireUsing` for `'using'` and `requireAwaitUsing` for `'await using'`. The fix still uses the first declarator.

### packages/lint/src/rules/no-effect-data-shape.ts
`OPTION_TAGS` (`Some`, `None`) picks `optionDataShape`, else `resultDataShape`. `EFFECT_SHAPE_TAGS` keeps its value.

### Documents (GREEN), group S3

5W1H of the group:
- Who: GREEN, code review.
- What: the line under each file.
- Where: `docs/`.
- When: after groups S1 and S2, because the generators read the catalogue.
- Why: AC 4. The guide gate asks that the `Fix:` of a hand-written rule section equals one fix of that rule.
- How:
  1. Make the hand edits, then run both generators.
  2. Run `pnpm nx run tools:test-docs` and `pnpm nx run tools:test-lint-rules`. `[RP-06]` fails while the rules page is stale.
  3. Leave `docs/architecture/plans/lint-and-tooling-plan.md` as it is: it is part of the spec mirror, which a plan does not edit.

### docs/rules/lint-rules.md
Generated: `node tools/scripts/render-rules-page.ts --write`. Write it again after the catalogue change. The page that the answer to Q531 made holds the older texts.

### docs/migration/effect-to-better-effect.md
The generated `rules` block comes from `node tools/scripts/render-migration-guide.ts --write`. By hand, the `Fix:` text of three sections: `### rule-no-ambient-clock` gets the fix of `ambientClock`, `### rule-no-effect-data-shape` the fix of `resultDataShape`, and `### rule-no-undisposed-handle` the fix of `requireAwaitUsing`.

### docs/migration/editor-tooling.md
The row `globalRandomInEffect` names `ambientRandom`. The row `globalTimersInEffect` names `ambientTimer` and keeps its `no-detached-work` part. The rows `globalDateInEffect` and `cryptoRandomUUIDInEffect` stay.

### Test ids
The prefix `MPL` (message per location) belongs to this PR. RED expectations below describe intended failures. The director verified the new tests with simulated GREEN. Verify the isolated RED result after the prerequisites.

| Id | Case | At RED |
|---|---|---|
| `[MPL-01]` | Each of the 24 messages has the `what` and `fix` of the table | fails |
| `[MPL-2922-01]` | `no-effect-data-shape` has no `effectDataShape` | fails |
| `[MPL-02]` | A callback that resumes with `die` first and with `fail` of a class later reports `autoCallbackFailure` once. The output has the `classify` that returns the class, and `reject` in both branches | fails |
| `[MPL-03] [regression]` | `const p = sem.acquire(), dir = await use(resource(m, r))` reports `requireUsing` once, with no fix | passes |
| `[MPL-04]` | `const n = 1, dir = await use(resource(m, r))` reports `requireAwaitUsing` once, with no fix | fails |
| `[MPL-05]` | One op with `Date.now()`, `new Date()`, `setTimeout`, `setInterval` and `Math.random()` reports `ambientClock` twice, `ambientTimer` twice and `ambientRandom` once, each at its call | fails |
| `[MPL-06]` | A function with `e._tag === 'Gone'` and `switch (e?._tag)` on the same failure reports `autoErrorTagRead` and `autoErrorTagSwitch` | fails |
| `[MPL-07]` | One `switch` with `case 'Some'` and `case 'Failure'` reports `optionDataShape` and `resultDataShape`, each at its case | fails |
| [MPL-08] | Four inherited type keys and an unrelated key produce no reports | inherited keys expose the old lookup |
| [MPL-09] | Five unknown TestClock calls give one unfixable fallback each | inherited keys expose the old lookup |
| [MPL-10] | Seven files, 17 non-import sites, correct pre-repair output and types | fails on unsplit ids |
| `[HOS-05]`, the rows `migrate-gen/autoValueType`, `autoErrorType` and `autoDepsType` | Behind a parameter, each type sample gives its own id once | fails: today's source gives `autoEffectType` |

[MPL-02] through [MPL-09] use both ESLint and Oxlint. The MPL prefix is local to this PR. No collision with the added ids on the Base. The new cases assert behaviour. No BDD comments or constant-only tests.

### Readers

- `packages/lint/test/site-key-guard.spec.ts`, `packages/lint/test/migrate-separates-words.spec.ts` and `packages/lint/test/hostile-variants.spec.ts` consume the corpus. Every automatic id needs a site. The parameter variant needs the three T2 rows. The synthetic invalid key in the guard exercises an unknown source. All three readers passed.
- `packages/lint/test/run-provide-site-key.spec.ts`, `packages/lint/test/schema-check-site-key.spec.ts`, `packages/lint/test/rules/migrate-combinators-shield.spec.ts`, `packages/lint/test/internal-entry.spec.ts` and `packages/lint/test/mapping-frozen.spec.ts` passed. The internal map remains frozen. This split leaves the prerequisite mapping digest alone.
- `packages/lint/src/internal/index.ts` still re-exports the same names. `packages/cli/src/mapping-table.ts` consumes the extra entries. `packages/cli/test/codemod-keys.spec.ts` keeps its construction and comparison controls. `packages/cli/test/mapping-table.spec.ts` and `packages/cli/test/codemod-report-run-provide-outcome.spec.ts` passed unchanged. T3 adds coverage of the changed sites.
- `packages/lint/src/kit/export-calls.ts`, `packages/lint/src/kit/platform-globals.ts` and `packages/lint/src/rules/airlock-needs-library-call.ts` retain the existing failure predicates. `isCertainFailureRead` still sees a boolean from `isComparedRead`. The rule exports consumed by `packages/lint/src/rules/index.ts` keep their signatures. All remaining rule importers and kept-id controls passed in the full lint project.
- `packages/lint/test/catalogue-messages.spec.ts` and `packages/lint/test/catalogue.spec.ts` check all rows. `packages/lint/src/catalogue/rows.ts` already joins the edited row groups. No rule registration, public entry, preset or scope changes. `packages/lint/src/catalogue/generated.ts` derives from separate rule-local rows. Its inputs and those of `.oxlintrc.json` stay unchanged.
- `tools/scripts/test/editor-tooling.spec.ts` uses its own clock sample. `tools/scripts/test/render-rules-page.spec.ts` and `tools/scripts/test/migration-guide.spec.ts` read the S3 outputs. Path readers such as `apps/website/project.json`, `apps/website/test/support/site-copy.ts` and `tools/scripts/test/generated-paths.spec.ts` keep the same paths. Verify generated text after S3.
- The initial base report lists additional import and path readers, truncating its tail. No module moves, registration changes or new config entries. The scoped test runs cover lint and CLI. Website and repository gates still need the full check.

### Hostile input (PC-053)

| Input | Read and result |
|---|---|
| Host syntax and binding records | Keep the host traversal and existing shape checks. Each new lookup uses the resolved member string for an own-property check and indexes at most once per selection. The clock eligibility check only tests ownership. Missing, inherited and ordinary unknown members get the T1 outcomes. A missing resolved binding short-circuits. |
| Cache call, receiver and key nodes | Existing argument and binding reads stay in the same helpers. Reuse the keyless decision without another tree scan. An unusable call retains the existing fallback. The reporter consumes one id and one text from the private edit. |
| Callback outcomes and ambient sources | Private finite unions created by the rule select frozen entries. No external option or open string indexes these two maps. |

There is no new external object boundary. Lint hosts supply parsed records. Source text cannot provide a proxy, getter, changing value or null in place of the host itself. A throwing host read still propagates. A syntactically valid identifier can spell a prototype name even on a frozen table, which is why the ownership checks are required.

### Syntax shapes and input forms

The trial row names below refer to the full reproducible probe in Measurements. Existing binding and fix decisions remain authoritative. No new parser for documents, arguments or text paths.

| Shape | Result and coverage |
|---|---|
| 1. Imports | `named`, `renamed`, `subpath`, `namespace` recognize Cache member calls. `type-only` query and `unrelated` do not. `renamed type` resolves in a type position. Bare named subpath calls belong to #4511. Nested Node built-ins do not supply Effect members. |
| 2. Shadowing | `parameter`, `const`, `var`, `enum` and `namespace shadow` hide the value. `erased namespace` does not. `receiver` preserves inner and outer names. [HOS-05] covers each site. No new binding is emitted. |
| 3. Nesting | `nested`, `repeated`, `deeper` retain one id per matched node. [MPL-10] also checks the two inner combinators in callback arguments. |
| 4. Types | `qualified`, `renamed type`, `leading` and `type import` cover type references, export, union, intersection, leading separators and an existing type import. `query` and `bases` skip typeof, extends and implements. |
| 5. Wrappers | `wrapped`, `cast`, `assertion`, `satisfies`, `optional` select the all-entry id for parenthesized module or receiver and wrapped arguments. [HOS-06] and [MPL-06] cover parenthesized modules and the optional tag chain. |
| 6. Use | `computed` stays outside the noncomputed member resolver. `value` and `noncalls` skip local alias, argument, re-export, assignment, typeof, void and new uses of the bare member. |
| 7. Text | `text` excludes comments and strings. `separator` covers an internal comment and embedded quote. [HOS-03] and [HOS-04] cover BOM and CRLF. |
| 8. Second pass | Each probe row checks stable output, including `partial`. [HOS-02] verifies parsing and idempotence. `ASI` covers already guarded following lines beginning with bracket, parenthesis and template. No statement boundary changes here. |
| 9. Missing or wrong values | `empty` retains an empty string key. `wrong arity` covers missing and extra arguments and spread. `effectful` refuses to discard a call. `keyless` drops an inert key. [MPL-08/09] exercise absent and inherited names. |
| 10. Type resolution | No compiler type computation. Unknown types, any, unions, intersections, optional keys, index signatures and outer arguments cannot change the string selector. `leading`, `qualified`, [MPL-08] and [MPL-10] check syntax and real output types. |

### Near misses
| Input | Looks like | Result | Test |
|---|---|---|---|
| a callback with `die` and `fail` | a callback that only dies | `autoCallbackFailure` | `[MPL-02]` |
| a permit before a resource in one declaration | a resource | `requireUsing` | `[MPL-03]` |
| a plain declarator before a resource | no acquisition | `requireAwaitUsing` | `[MPL-04]` |
| a type reference behind a parameter with the import's name | a hidden name | its own id | `[HOS-05]` |
| an inert key on a zero-argument lookup vs a real key | same member and arity | `autoCacheKeyless` vs `autoCacheMember` | [T-1335], [MPL-10] |
| a renamed all-entry call | no mapping key in the leading source | `autoCacheClear` and `Cache.invalidateAll` | [MS-05], [MPL-10] |
| prototype member vs known own entry | both resolve on ordinary objects | ignore type or give clock fallback | [MPL-08], [MPL-09] |
| tag comparison vs optional switch | same property | read vs switch id | [MPL-06] |

### Interruptions
None: the change is synchronous and keeps no state.

### Unconverted files

None on the patched TypeScript set. The director's initial main-only scan of 43 files had four findings. The branch removes the two constant restatements and S1 removes both broken links. The first 47-file proof found one missing async modifier in T3. The final T3 fixture uses an async mapper. The patched 48-file run including the two simulated mapping paths returned zero findings.

### Size

One diagnostic concern. The source and test-support additions and hand edits remain well below the 1,000-line aim. Generated pages and spec files do not count.

### Measurements

Director on `dd1ded35e1870af1c2916e6449ae36d787c63de6`. The supplied plan-base report exited 1 on the prior Base for the two T2 contracts touched by #5316. Both edits fit beside the changed no-comments text. The generated rules page needs S3. Recheck the Base after the prerequisites land.

The trial combined T1–T3 and S1–S2 with the corrected rewrite, its three output assertions, the mapping replacement and [FM-08]. To reproduce the baseline, substitute `invalidateAll()` for `clear()` in the one-receiver path and three outputs described in {{issue:cache-output}}. In `packages/lint/src/mapping/seed-module-entries.ts`, replace the `Cache.invalidateAll` replacement with `memoised.invalidateAll()`. On this Base, [FM-08] printed `4c87112e88b7e7143192eaaa9ffea8b63137a1ea2d8a7125c47bf0d8a1dea6f1` for `MAPPING_HASH_ON_MAIN` in `packages/lint/test/mapping-frozen.spec.ts`. After #5174 use the merged mapping and pin. Neither mapping path is a #2922 edit. The proof did not regenerate documentation.

| Director report | Scope and result |
|---|---|
| `inputs/test-report-r1.md` | Prerequisite simulation alone. The two cache specs passed 94 and 96 tests, export migration passed 21. The expected [FM-08] mismatch provided the digest above. |
| `inputs/test-report-r1-3.md` | T1/S2 generator 78, clock 62 and keyless 18 passed. Hostile variants 684, contracts 24, message pins 25, catalogue 16 and format 6 passed. The initial shape and CLI trials required the adjustments below. |
| `inputs/target-runs/r2-1-tools-changed-lint.log` | `pnpm nx run tools:changed-lint` exited 0 on 48 files. |
| `inputs/target-runs/r2-2-lint-test.log` | `pnpm nx run lint:test` passed 15,962 tests in 444 files. |
| `inputs/target-runs/r2-3-cli-test.log` | `pnpm nx run cli:test` passed 2,432 tests in 235 files. ESLint printed circular-fix warnings for other temporary `src/m.ts` fixtures. |
| `inputs/test-report-r2-4.md` | Individual Rstest runs passed. T3 1, syntax trial 38, frozen mapping 8, site guard 8, site keys 10, cache 94, characterization 96, test ids 31 including [TI-08], catalogue 16 and format 6. |

The initial syntax probe misclassified a namespace import, an erased namespace and a computed read. The final trial distinguishes runtime shadowing from erased declarations, checks the existing noncomputed resolver and adds a runtime namespace control. The first T3 trial assumed input coordinates and missed two nested reports. The saved T3 fixture uses observed pass coordinates. A one-class switch generated a default that fails TS1360. {{issue:single-switch}} records that output defect. T3 uses a two-class union for which the exhaustiveness check compiles.

Two manual applications from T3 are `Cache.invalidate(users, 'a')` → `users.invalidate('a')` and `C.invalidate(profile, 'active')` → `profile.invalidate()`. Both spellings of `invalidateAll(users)` become `users.invalidateAll()`. The fixture supplies the real typed memos and checks all seven files before repair. T1 also pins `Cache.invalidateAll(c)` → `c.invalidateAll()` and `Cache.invalidate(cache, key)` → `cache.invalidate()` on a keyless lookup.

<details>
<summary>Reproducible syntax trial, including all 38 rows</summary>

Use this temporary spec at `packages/lint/test/message-shapes-trial.spec.ts` only in the director's scratch request with the planned source. The run is `run-tests` on that spec. Exclude it from the PR and from project totals. T3 above holds the other trial used for the final counts.

```ts
import { expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

const header = "import { Cache } from 'effect';\n";
const all = 'Cache.invalidateAll(c)';
const keyed = "Cache.invalidate(c, 'a')";
const noKey = "const c = memo(() => load());\n";
const call = 'autoCacheClear';
const one = 'autoCacheMember';
const zero = 'autoCacheKeyless';
const manual = 'fallbackCacheMember';
const rows: readonly (readonly [string, string, readonly string[]])[] = [
  ['named', header + all, [call]],
  ['renamed', "import { Cache as C } from 'effect'; C.invalidateAll(c);", [call]],
  ['subpath', "import * as C from 'effect/Cache'; C.invalidateAll(c);", [call]],
  ['namespace', "import * as E from 'effect'; E.Cache.invalidateAll(c);", [call]],
  ['type-only', "import type { Cache } from 'effect'; type T = typeof Cache.invalidateAll;", []],
  ['unrelated', "import { Cache } from './other'; " + all, []],
  ['parameter', header + 'function f(Cache: Local){' + all + '}', []],
  ['const', header + '{ const Cache = other; ' + all + '}', []],
  ['var', header + 'function f(){ if (ready) {var Cache = other;} ' + all + '}', []],
  ['enum', header + '{enum Cache { A } ' + all + '}', []],
  ['erased namespace', header + 'namespace N { namespace Cache {} ' + all + '}', [call]],
  ['namespace shadow', header + 'namespace N { namespace Cache {export const invalidateAll = local;} ' + all + '}', []],
  ['nested', header + 'Cache.invalidateAll(Cache.invalidateAll(c))', [call, call]],
  ['repeated', header + '[' + all + ', ' + keyed + ']', [call, one]],
  ['deeper', header + 'void f(' + all + ')', [call]],
  ['wrapped', header + '(Cache).invalidateAll((c))', [call]],
  ['cast', header + 'Cache.invalidateAll(c as T)', [call]],
  ['assertion', header + 'Cache.invalidateAll(c!)', [call]],
  ['satisfies', header + 'Cache.invalidateAll(c satisfies T)', [call]],
  ['optional', header + 'Cache.invalidateAll(owner?.c)', [call]],
  ['computed', header + "Cache['invalidateAll'](c)", []],
  ['value', header + 'const fn = Cache.invalidateAll; f(fn); export { fn };', []],
  ['noncalls', header + 'Cache.invalidateAll = f; typeof Cache.invalidateAll; void Cache.invalidateAll; new Cache.invalidateAll(c);', []],
  ['text', header + '"Cache.invalidateAll(c)"; /* Cache.invalidateAll(c) */', []],
  ['separator', header + "Cache/**/.invalidate(c, \"a'b\")", [one]],
  ['partial', header + 'c.invalidateAll(); ' + all, [call]],
  ['empty', header + "Cache.invalidate(c, ''); Cache.invalidateAll();", [one, manual]],
  ['wrong arity', header + 'Cache.invalidateAll(c, 1); Cache.invalidate(c); Cache.invalidateAll(...xs);', [manual, manual, manual]],
  ['keyless', header + noKey + keyed, [zero]],
  ['effectful', header + noKey + 'Cache.invalidate(c, pick())', [manual]],
  ['receiver', header + 'function f(c: Cache) { {const c = other; Cache.invalidateAll(c);} Cache.invalidateAll(c); }', [call, call]],
  ['ASI', header + all + '\n;[1].map(f)\n;(f)()\n;`tag`', [call]],
];
const types: readonly (readonly [string, string, readonly string[]])[] = [
  ['renamed type', "import type { Effect as E } from 'effect'; export type T = E.Success<typeof job>", ['autoValueType']],
  ['qualified', "import { Effect } from 'effect'; type T = Effect.Success<typeof job> | Effect.Error<typeof job>;", ['autoValueType','autoErrorType']],
  ['bases', "import { Effect } from 'effect'; interface X extends Effect.Success<typeof job> {} class Y implements Effect.Error<typeof job> {}", []],
  ['query', "import { Effect } from 'effect'; type T = typeof Effect.Success;", []],
  ['leading', "import { Effect } from 'effect'; type T = | Effect.Effect<any> | (Effect.Services<typeof job> & X); type U = & Effect.Error<typeof job> & Y;", ['autoEffectType','autoDepsType','autoErrorType']],
  ['type import', "import type { ValueOf } from '@better-effect/core'; import { Effect } from 'effect'; type T = Effect.Success<typeof job>;", ['autoValueType']],
];
for (const [rule, cases] of [['migrate-cache',rows],['migrate-gen',types]] as const) {
  for (const [name, code, ids] of cases) {
    it(name, () => {
      const l = new Linter();
      const config: Linter.Config[] = [{
        files: ['**/*.ts'], languageOptions: { parser: tseslint.parser },
        plugins: { be: { rules: rulesOf(plugin) } }, rules: { ['be/' + rule]: 'error' },
      }];
      const actual = l.verify(code,config,'sample.ts').map(m=>m.messageId ?? m.message);
      const {output} = l.verifyAndFix(code,config,'sample.ts');
      expect({actual,again:l.verifyAndFix(output,config,'sample.ts').output}).toStrictEqual({actual:ids,again:output});
    });
  }
}
```

</details>

The project tests and changed-lint do not certify the full PR. Run type checks, the generators, documentation tests and `pnpm check` after GREEN. Keep the tests frozen.

### Caveats
- #5316 changed only the no-comments contracts in the two refreshed test paths. Preserve those edits when regenerating the rules page.
- Main moved the three enforce rows out of `packages/lint/src/catalogue/rows.ts` into `packages/lint/src/catalogue/rows/enforce/`.
- Main renamed the fake clock method to `setTime` (#4931), and gave the failure example its type argument.
- The first GREEN commits, `f044ad3924` and `e619a5c71b` on `origin/wip/2922`, come from before those changes. GREEN can read them as a source. Where they differ, main's `setTime`, the typed `rejectOrder` example, the two crypto ids and the `rows/enforce/` files hold.
- The same kind of dead `@see` link stands on other names of the internal entry, in files that this plan does not touch: #5324.

## 📐 Standards and patterns
- ST-21: one issue, one concern, one PR.
- ST-22: Conventional Commits, for example `feat(lint): one message id per location for nine mapping-style fixes (DL-456)`.
- ST-46: clean room, the change adds no outside code.
- EA-01: the order of precedence, DL-456 decides the form of a fix.
- PC-121: meaningful names, see "Why an agent reads each new name correctly".
- PC-050: as the request names it, for the rule messages.
- PC-053: see "Hostile input".
- DL-456 and Q385 A: one action per message, and two ids for two locations.

No deviation, no exception list and no allow list.

## 🔍 Code review
Check that each new id fires only at the location its fix fits.

Review the cache text against the actual memo type and the merged rewrite. Check both ownership guards before either map is indexed, including eligibility for a grouped clock edit. Compare T3 drafts with the actual pass that reported them.

Other risks include the following.
1. `NAMED_OP_MESSAGES`: a missing id silently removes the op name from the automatic fix.
2. `comparedReadOf`: `isComparedRead` also decides `isCertainFailureRead`. A wrong answer changes detection in other rules.
3. The id of a declaration with several declarators comes from the first acquisition, while the fix looks at the first declarator.

## 🔗 Dependencies

Depends on #5174

Depends on {{issue:cache-output}}

#5174 owns the mapping and digest. {{issue:cache-output}} owns the executable edit and the three pinned outputs. Confirm both on main before the next RED freeze. If one PR has already delivered the other prerequisite, verify its criteria against main before proceeding. #2858 is merged. #4446, #4511 and {{issue:single-switch}} are separate work.

Decisions and standards for this split are DL-230, DL-456 (Q385 A), DL-602 (Q531) and PC-050.
