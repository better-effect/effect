## 🎯 What

Apply DL-388 at the call to both kernel string-union options.

- `scope(…, { onExit })` in [packages/kernel/src/scope.ts](https://github.com/better-effect/effect/blob/6b4aaf607ce43634bd501821939efcc833093123/packages/kernel/src/scope.ts) (`'abort' | 'join'`)
- `fakeClock({ sleep })` in [packages/kernel/src/fake-clock.ts](https://github.com/better-effect/effect/blob/6b4aaf607ce43634bd501821939efcc833093123/packages/kernel/src/fake-clock.ts) (`'virtual' | 'real'`)

Both functions call `panic` with a `TypeError` that names the function, option, allowed values and received value. A shared internal helper, `describeReceived`, follows `describeInFlight` in `packages/cache/src/memo-options.ts` (#252) and `describeOnBuildFailure` in `packages/wire/src/wire.ts` (#1565). It quotes strings, prints numbers in decimal, renders `null` literally and uses only `typeof` for other values. An omitted or undefined option selects the default.

Base: 6b4aaf607ce43634bd501821939efcc833093123

## 🧠 Why

DL-388 (Q302 on #252, recorded in #2411) and G8 PC-122 require synchronous TypeError defects for unknown string-union options.

The Base has two different failure modes.

- `scope` reads `options?.onExit ?? DEFAULT_ON_EXIT` and throws `panic(new RangeError(INVALID_ON_EXIT_MESSAGE))` with the fixed text `onExit must be 'abort' or 'join'`. The text does not say what came in, `null` silently means the default, and the error class is wrong for DL-388.
- `fakeClock` has `const real = options.sleep === 'real'`, so `'fast'` silently means `'virtual'`.

**Reproduction on the Base**

Apply the RED declarations, stub and tests below with the original function bodies. Run `packages/kernel/test/fake-clock.spec.ts` and `packages/kernel/test/scope-validation.spec.ts` as described under Measurements. DL-388 requires a synchronous TypeError identifying the option, allowed modes and received value.

- An invalid `sleep` with `now: NaN` reaches the time check and throws the RangeError `fakeClock: expected a finite time, got NaN` (FK-01). The object and changing getter cases and FK-06 return a clock without throwing.
- Invalid `onExit` throws RangeError with the prefix alone in the RED simulation (SX-01 through SX-03). The original nullish fallback also accepts `null`.
- With the proposed GREEN logic all of these cases pass. The branch still holds RED code.

## ✅ Acceptance criteria

1. **Given** `onExit` set to `'detach'`, `''`, `'Join'`, `5`, `true`, `null` or `{}` from untyped code, **when** `scope(body, options)` is called, **then** it throws a `TypeError` at the call, the body never runs, and the message is `scope: onExit must be 'abort' or 'join', got <x>`, with `<x>` = `'detach'`, `''`, `'Join'`, `5`, `boolean`, `null`, `object`.
2. **Given** `sleep` set to `'fast'`, `''`, `'Real'`, `1`, `true`, `null` or `{}` and `now: NaN`, **when** `fakeClock(options)` is called, **then** it throws a `TypeError` (not the `RangeError` of `now`, so `sleep` is checked first), and the message is `fakeClock: sleep must be 'virtual' or 'real', got <x>` in the same way.
3. **Given** an object whose `toString` and `Symbol.toPrimitive` count their calls, **when** it is passed as `onExit` or as `sleep`, **then** the message ends in `got object` and the count stays 0.
4. **Given** a getter for `onExit` or `sleep` that returns an unknown value on the first read and a valid one on later reads, **when** the call runs, **then** it throws with the first value, and the getter ran once (PC-053, PC-019).
5. **Given** `undefined` for either option, or the option left out, **when** the call runs, **then** the defaults are `DEFAULT_ON_EXIT` (`'abort'`) and the new `DEFAULT_FAKE_CLOCK_SLEEP` (`'virtual'`, a sleep makes a virtual timer). `null` throws (criteria 1 and 2).
6. **Given** `describeReceived(value)`, **when** it is called, **then** a string gives `'text'`, a number gives its decimal text (`5`, `-1.5`, `NaN`, `Infinity`), `null` gives `null`, and `undefined`, a boolean, a bigint, a symbol, a function, an array and an object give their `typeof` result. It never calls `String()` on a non-number and never throws.
7. **Given** the valid values `'abort'`, `'join'`, `'virtual'`, `'real'` and an invalid `abandonAfter` or `now`, **when** the calls run, **then** unchanged callers still work, and `abandonAfter` and `now` stay `RangeError` (PC-042, number ranges).
8. **Given** `pnpm check`, **when** it runs on the PR, **then** every gate passes, `changed-lint` reports 0 findings, `jscpd` finds 0 new clones and `clean-room` prints `0 shared lines`.

| Criterion | `packages/kernel/test/scope-validation.spec.ts` | `packages/kernel/test/fake-clock.spec.ts` | `packages/kernel/test/describe-received.spec.ts` |
|---|---|---|---|
| 1 | `SX-01` | | |
| 2 | | `FK-01`, `FK-06` | |
| 3 | `SX-02` | `FK-02` | `KDR-04` |
| 4 | `SX-03` | `FK-03` | |
| 5 | `SX-04` | `FK-04` | |
| 6 | | | `KDR-01` to `KDR-04` |
| 7 | `SX-04`, the `abandonAfter` rows | `FK-04`, `FK-05`, the real-mode case | |

Criterion 8 includes `packages/kernel/test/entry-points.spec.ts` (KEX-01 and the root exclusions), `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` (RC-09), `tools/scripts/test/doc-pages-current.spec.ts` (DP-15), `pnpm test-ids` and the full check.

## 📦 Public API & types

- `@better-effect/kernel/internal` gains `describeReceived(value: unknown): string`. It describes the value that was received. Its result goes after "got" (DL-235).
- The kernel root gains `DEFAULT_FAKE_CLOCK_SLEEP = 'virtual'` (CC-15) and `INVALID_FAKE_CLOCK_SLEEP_MESSAGE = "fakeClock: sleep must be 'virtual' or 'real', got "`.
- `INVALID_ON_EXIT_MESSAGE` keeps its name. Its value becomes the prefix `"scope: onExit must be 'abort' or 'join', got "`, as `INVALID_MEMO_IN_FLIGHT_MESSAGE` and `INVALID_ON_BUILD_FAILURE_MESSAGE` are prefixes.
- No type changes. `ScopeOptions`, `FakeClockOptions` and `FakeClock` stay as they are.
- Core, test and kit re-export none of the new names.

## ⚙️ Runtime & behaviour

- `scope` reads `options?.onExit` once into `given`, uses `DEFAULT_ON_EXIT` only when `given === undefined`, then reads `abandonAfter` and validates the exit mode before validating the timeout, preserving the existing read order. The throw stays synchronous at the call, so the body never runs.
- `fakeClock` reads `options.sleep` once and checks it before it reads `now`.
- Guards narrow `unknown` with `typeof` and `===` (no `as`).

**Hostile input (PC-053)**

- `scope` reads `onExit` once. The first getter or proxy result decides (SX-03). A thrown getter error escapes unchanged before the body runs. Null and unusable values throw (SX-01). No object coercion runs (SX-02).
- `fakeClock` reads `sleep` once with identical getter and proxy semantics (FK-03). A thrown getter error escapes unchanged. Invalid values including null throw (FK-01) without object coercion (FK-02) or reading `now` (FK-06).
- `describeReceived` reads no properties, even on proxies or objects with hostile conversion methods (KDR-04).

- `abandonAfter` is read once after `onExit`, even when the exit value is invalid. `now` is read once for a valid sleep mode and zero times for an invalid one. Each getter or proxy supplies only its first value. Thrown errors propagate immediately. The existing nullish defaults and numeric range checks stay in place.

**Input forms** — none. The change reads no source code, document, config or command arguments.

**Near misses** — a value that differs only in case (`'Join'`, `'Real'`) and the empty string are unknown values (`SX-01`, `FK-01`). `undefined` is the default and `null` is not (`SX-04`, `FK-04`, `SX-01`, `FK-01`). An own property set to `undefined` acts as a missing one (`SX-04`, `FK-04`).

**Interruptions** — none. Both checks are synchronous, and they write and keep no state.

## 🔍 Lint & CLI

No rule change. `.oxlintrc.json` lists the public names of each kernel file, so it is generated again. `[RC-09]` of `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` fails while it is stale.

## 📚 Docs & migration

The [owner’s answer on #3180](https://github.com/better-effect/effect/issues/3180#issuecomment-8136520059) and DL-608 require each name to have one page. The two new constants and `INVALID_ON_EXIT_MESSAGE` are kernel-only exports. Their doc blocks link to their individual `/api/kernel/<Name>` pages. Existing re-exports keep their core or test links. Keep every other public doc block in `packages/kernel/src/scope.ts` and `packages/kernel/src/fake-clock.ts`, including those added by #4931. The internal helper stays off the root entry and has no public page or doc block (DL-292).

**Blocked by #2330.** [Its planning instructions](https://github.com/better-effect/effect/issues/2330#issuecomment-8136521008) cover the original kernel-only pages and require the generator filter as a separate prerequisite. On this Base, adding the three pages activates the current generator for all kernel exports. DP-15 then requires duplicate pages for names such as `fakeClock` and `scope`, and missing pages for the five other original kernel-only names. Wait for the filter and original pages. After #2330, refresh the Base, retain its links and existing examples, regenerate the changed page and add the two new ones. Repeat the documentation and lint checks before plan review.

RED supplies a runnable constant example per kernel page. GREEN adds the refusal examples to `packages/test/docs/fake-clock.md` and `packages/core/docs/scope.md`. The generated parts of those two pages stay unchanged.

## 🚫 Out of scope

- #274 covers `FakeClock.pending` as a method. The new cases and the samples of this plan do not read `pending`.
- `cache` and `wire` keep their local `describeInFlight` and `describeOnBuildFailure`. A switch to `describeReceived` is a separate change. The three helpers give the same text, and the specs of all three pin it.
- A re-export of `DEFAULT_FAKE_CLOCK_SLEEP` from `@better-effect/test`.
- Lint rule options, CLI-internal options, `abandonAfter`, `now` and other number options.

## 🛠️ How (one PR closes this issue)

**Backbone and ownership**

PR #5182 already has the `describeReceived` stub, two new constants and the updated message prefix in commits `71a39474c` and `5937e6c3a`. No callable type changes. RED owns the declarations, generated outputs, tests and test helpers. GREEN implements the guards and helper and updates the two usage examples after test review. The full spec additions appear below.

**State of the branch**

The director’s merge stopped in two files. Resolve both in RED.

1. In `packages/kernel/test/scope-validation.spec.ts`, keep main’s kernel location and imports from #4959. Bring over the branch’s `ScopeOptions` and untyped helpers with kernel-relative paths as shown below. Keep the branch’s SX cases, replace SX-04 and leave `packages/core/test/scope-validation.spec.ts` absent.
2. In `packages/kernel/test/entry-points.spec.ts`, combine main’s `[KEX-01] [regression]` from #4992 with the branch’s count of 26. Preserve the 10 type names and the updated root exclusion count.

RED also renames all four helper cases to KDR, replaces FK-04, adds FK-06, updates the documentation links and pages, and regenerates the outputs below. Before freezing, verify that both conflicts are resolved on the actual branch. Run `pnpm test-ids`, all four changed kernel specs, the doc-page check and the RED gates. Only the expected RED failures in Measurements should remain.

### packages/kernel/test/scope-validation.spec.ts

- RED replaces the old DL-28 RangeError loop with SX-01 through SX-04 for criteria 1, 3, 4, 5 and 7. Keep the branch’s `refusedOnExit(got)`, rejection table, never-called body assertion, hostile object and single-read getter. Use the imports below. Preserve the five DL-17 timeout cases and the DL-28 type case on main.
- The previous SX-04 only checked for a function. Use `group` and `group.signal` under DL-138 and G8 PC-121. For each of the five rows below, check completion and then signal state. This distinguishes a default abort from join even for an own property set to undefined.

### packages/kernel/test/fake-clock.spec.ts

- RED replaces the branch’s FK-04 with the version below that advances an explicit virtual clock as well as both default forms. Add FK-06 after FK-05 to prove invalid sleep prevents even the first read of `now`. These cover criteria 2, 5 and 7.
- Keep the branch’s imports, `refusedSleep(got)`, FK-01 through FK-03 and FK-05 for criteria 2, 3, 4 and 7. Leave the existing real host wait case immediately after the added cases.

### packages/kernel/test/support/untyped-options.ts (new)

- RED retains the branch’s shared helpers beside the other kernel test utilities. Three suites need the same untyped inputs. `withOption` uses `Reflect.set` to represent an own undefined property under `exactOptionalPropertyTypes`. `hostileObject` counts both conversion methods and `changingOption` counts getter reads. Use the code below without casts.

### packages/kernel/test/describe-received.spec.ts (new)

- RED edits the branch’s four titles in order. Use `[KDR-01]` for strings, `[KDR-02]` for numbers, `[KDR-03]` for null and other types and `[KDR-04]` for hostile objects. Keep the existing bodies, `@DL-388` suffixes and import from `../src/internal/describe-received.ts`.
- Criteria 3, 6 and 8 require safe descriptions and unique case IDs. #4987 already uses the old prefix in `packages/tools/repo-checks/test/docs-samples-conversion.spec.ts`. Leave that suite unchanged.

### packages/kernel/test/entry-points.spec.ts

- RED resolves the title conflict with `[KEX-01] [regression] the internal entry exports exactly the 26 runtime and 10 type names`. Keep `expect(PLUMBING_RUNTIME).toHaveLength(26)` and `expect(PLUMBING_TYPES).toHaveLength(10)`, and the comparisons against the actual exports. This protects criterion 8 and retains the ID assigned by #4992.
- Preserve the branch’s `'describeReceived'` after `'combineEndings'` in `PLUMBING_RUNTIME`, both new constants in `ROOT_RUNTIME_KEPT` and the title `[regression] the root entry exports none of the 35 plumbing names`. The root excludes 26 runtime plus 10 type names minus `Work`, which both entries export.

### packages/kernel/src/internal/describe-received.ts (new)

- RED keeps the branch’s typed stub. Import `notImplemented` from `../not-implemented.ts` and declare `export const describeReceived: (value: unknown) => string = notImplemented;`. This preserves the final signature for callers.
- GREEN replaces the entire file with the formatter below for criteria 3 and 6. Only numbers reach `String()`.

  ```ts
  export function describeReceived(value: unknown): string {
    if (typeof value === 'string') return `'${value}'`;
    if (typeof value === 'number') return String(value);
    return value === null ? 'null' : typeof value;
  }
  ```

### packages/kernel/src/internal/index.ts

- RED keeps the branch’s `export { describeReceived } from './describe-received.ts';` after the `CombinedEnding` and `ObservedEnding` type export from `./combine.ts`. This exposes the shared formatter only through the internal entry.

### packages/kernel/src/index.ts

- RED retains the branch’s multiline export from `./fake-clock.ts`. Keep `DEFAULT_FAKE_CLOCK_START` and `fakeClock` and include `DEFAULT_FAKE_CLOCK_SLEEP` and `INVALID_FAKE_CLOCK_SLEEP_MESSAGE` for the public default and prefix.

### packages/kernel/src/fake-clock.ts

- In RED keep the two declarations after `DEFAULT_FAKE_CLOCK_START` and update their `@see` links to the kernel pages required by DL-608. Leave the sleep logic for GREEN.

  ```ts
  /**
   * The `sleep` mode that `fakeClock` uses when the options have none: a sleep makes a virtual timer.
   * @see https://better-effect.dev/api/kernel/DEFAULT_FAKE_CLOCK_SLEEP
   */
  export const DEFAULT_FAKE_CLOCK_SLEEP = 'virtual';

  /**
   * The start of the message for a `sleep` value that `fakeClock` does not accept; the received value follows.
   * @see https://better-effect.dev/api/kernel/INVALID_FAKE_CLOCK_SLEEP_MESSAGE
   */
  export const INVALID_FAKE_CLOCK_SLEEP_MESSAGE =
    "fakeClock: sleep must be 'virtual' or 'real', got ";
  ```

- GREEN imports `describeReceived` from `./internal/describe-received.ts` for criteria 2–5 and 7. Insert the helper before the `fakeClock` doc block. Replace `const real = options.sleep === 'real';` with the call below before `toMillis` reads `now`.

  ```ts
  function sleepsForReal(value: unknown): boolean {
    if (value === undefined || value === DEFAULT_FAKE_CLOCK_SLEEP) {
      return false;
    }
    if (value === 'real') {
      return true;
    }
    return panic(new TypeError(`${INVALID_FAKE_CLOCK_SLEEP_MESSAGE}${describeReceived(value)}`));
  }
  ```

  ```ts
  const real = sleepsForReal(options.sleep);
  ```

### packages/kernel/src/scope.ts

- In RED retain the branch’s value `"scope: onExit must be 'abort' or 'join', got "` for `INVALID_ON_EXIT_MESSAGE` and the summary “The start of the message for an `onExit` value that `scope` does not accept; the received value follows.” Use `@see https://better-effect.dev/api/kernel/INVALID_ON_EXIT_MESSAGE` per DL-608. Keep the rest of main’s doc blocks and source changes from #4951. No RED logic change.

- GREEN imports `describeReceived` from `./internal/describe-received.ts`. For criteria 1, 3, 4, 5 and 7 replace `const exit: unknown = options?.onExit ?? DEFAULT_ON_EXIT;` with the single read and undefined check below. Replace only the panic in the exit guard. Keep the timeout check and body scheduling intact.

  ```ts
  const given: unknown = options?.onExit;
  const exit = given === undefined ? DEFAULT_ON_EXIT : given;
  ```

  ```ts
  return panic(new TypeError(`${INVALID_ON_EXIT_MESSAGE}${describeReceived(exit)}`));
  ```

### packages/kernel/etc/kernel.api.md

- RED retains the generated report on the branch. The director refreshes it with `pnpm nx run kernel:api-report-write` under `ze-factory/config/ze-factory.json`. Check the two new constant declarations and the changed literal for `INVALID_ON_EXIT_MESSAGE` against main. Never hand-edit the report.

### .oxlintrc.json

- In RED the director runs `pnpm run gen:lint-config` for the index changes under `ze-factory/config/ze-factory.json`. RC-09 checks this output. Main lists the kernel exports three times. The branch patch updates only the first list. Expect both new constants under `packages/kernel/src/fake-clock.ts` and `describeReceived` under `packages/kernel/src/internal/describe-received.ts` in all three lists. Keep the generated output without hand edits.

### .changeset/kernel-option-values-typeerror.md (new)

- RED retains the branch’s `'@better-effect/kernel': patch` entry for the public API change. Its release note describes the new TypeErrors, both exported constants and the change to a prefix for `INVALID_ON_EXIT_MESSAGE`.

### packages/kernel/docs/default-fake-clock-sleep.md (new)

- RED uses the director’s `pnpm nx run tools:doc-pages -- --package kernel` output after #2330. Add the page for `DEFAULT_FAKE_CLOCK_SLEEP` so its kernel-only link resolves. DL-217 and DL-608 require the page and a runnable sample. Edit only `## Examples` by hand.

  ```ts
  import { strict as assert } from 'node:assert';
  import { DEFAULT_FAKE_CLOCK_SLEEP } from '@better-effect/kernel';

  assert.equal(DEFAULT_FAKE_CLOCK_SLEEP, 'virtual');
  ```

### packages/kernel/docs/invalid-fake-clock-sleep-message.md (new)

- RED uses the director’s `pnpm nx run tools:doc-pages -- --package kernel` output after #2330. Add the page for `INVALID_FAKE_CLOCK_SLEEP_MESSAGE` so its kernel-only link resolves. DL-217 and DL-608 require the page and a runnable sample. Edit only `## Examples` by hand.

  ```ts
  import { strict as assert } from 'node:assert';
  import { INVALID_FAKE_CLOCK_SLEEP_MESSAGE } from '@better-effect/kernel';

  assert.equal(INVALID_FAKE_CLOCK_SLEEP_MESSAGE, "fakeClock: sleep must be 'virtual' or 'real', got ");
  ```

### packages/kernel/docs/invalid-on-exit-message.md (new)

- RED uses the director’s `pnpm nx run tools:doc-pages -- --package kernel` output after #2330. This page is absent on this Base. Once #2330 supplies it, update the original page for the changed prefix and remove the new-file designation on refresh. Keep existing examples that remain correct and adjust any outdated expectation. DL-217 and DL-608 require the page and a runnable sample. Edit only `## Examples` by hand.

  ```ts
  import { strict as assert } from 'node:assert';
  import { INVALID_ON_EXIT_MESSAGE } from '@better-effect/kernel';

  assert.equal(INVALID_ON_EXIT_MESSAGE, "scope: onExit must be 'abort' or 'join', got ");
  ```

### packages/test/docs/fake-clock.md

- GREEN replaces `No examples yet.` under `## Examples` with a runnable demonstration of virtual time and invalid sleep. The refusal requires the implemented guard.

  ```ts
  import { strict as assert } from 'node:assert';
  import { fakeClock } from '@better-effect/test';

  const clock = fakeClock({ sleep: 'virtual' });
  const sleeping = clock.sleep(1_000);
  await clock.advance(1_000);
  await sleeping;
  assert.equal(clock.now(), 1_000);

  const untyped = {};
  Reflect.set(untyped, 'sleep', 'fast');
  assert.throws(() => fakeClock(untyped), {
    name: 'TypeError',
    message: "fakeClock: sleep must be 'virtual' or 'real', got 'fast'",
  });
  ```

### packages/core/docs/scope.md

- GREEN appends a separate example under `## Examples` after the existing `loadAll` example. Preserve that sample and show both successful `join` and synchronous refusal at the call.

  ```ts
  import { strict as assert } from 'node:assert';
  import { run, scope } from '@better-effect/core';

  const answer = scope(async () => 42, { onExit: 'join' });
  assert.deepEqual(await run(answer), { kind: 'ok', value: 42 });

  const untyped = {};
  Reflect.set(untyped, 'onExit', 'detach');
  assert.throws(() => scope(async () => 42, untyped), {
    name: 'TypeError',
    message: "scope: onExit must be 'abort' or 'join', got 'detach'",
  });
  ```

## 👀 Readers (files that read a changed file and stay as they are)

- `packages/core/test/index.spec.ts` lists `INVALID_ON_EXIT_MESSAGE` among the names core excludes. The name stays and the GREEN simulation passed.
- `tools/scripts/banned-words-exceptions.json` names only by name, which stays unchanged.
- `packages/test/src/fake-clock.ts` and `packages/kit/src/test.ts` re-export only names that stay. `packages/test/test/fake-clock-reexport.spec.ts` pins the unchanged six runtime names of the test entry.
- `packages/kernel/test/options-read-once.spec.ts`, `packages/kernel/test/scope-lifecycle.spec.ts` and `packages/kernel/test/scope-abandon.spec.ts` use valid values. They passed on the throwaway GREEN.
- `tools/scripts/test/changed-lint-baseline.spec.ts` names the path of `fake-clock.ts` to read its lint rules, not its text.
- `packages/kernel/README.md` lists the raw platform calls of `packages/kernel/src/fake-clock.ts`. This fix adds none.
- `packages/core/test/behaviour-scope-rows.spec.ts` reads the scope implementation. Its valid calls keep the same modes, signatures and lifecycle. Other consumers of unchanged names through the kernel and core barrels keep their signatures. The internal helper has no prior callers.
- `tools/scripts/changed-lint-pages.ts` derives the allowed links from page headings. `tools/scripts/test/doc-pages-current.spec.ts` checks the complete set through `tools/scripts/doc-pages.ts`. The latter currently includes names documented elsewhere. #2330 requires its filter first.
- `packages/tools/repo-checks/test/docs-samples-conversion.spec.ts` retains the IDs introduced in #4987. No new case reuses them.

## 📏 Measurements

The director measured patches on `6b4aaf607ce43634bd501821939efcc833093123`. The branch at `5937e6c3a203e059a45dce9edf4ee3ddbf34956e` stopped at the two conflicts above. These results cover the planned resolutions on main. The merged branch remains untested.

| Spec | RED failures / cases | GREEN failures / cases |
|---|---|---|
| `packages/kernel/test/describe-received.spec.ts` | 4 / 4 | 0 / 4 |
| `packages/kernel/test/fake-clock.spec.ts` | 4 / 20 | 0 / 20 |
| `packages/kernel/test/scope-validation.spec.ts` | 3 / 10 | 0 / 10 |
| `packages/kernel/test/entry-points.spec.ts` | 0 / 17 | 0 / 17 |
| `packages/kernel/test/options-read-once.spec.ts` | not run | 0 / 3 |
| `packages/kernel/test/scope-lifecycle.spec.ts` | not run | 0 / 11 |
| `packages/kernel/test/scope-abandon.spec.ts` | not run | 0 / 11 |
| `packages/core/test/index.spec.ts` | not run | 0 / 40 |
| `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` | not run | 0 / 11 |

- RED had 11 failures in 51 cases. KDR-01 through KDR-04 hit the stub. FK-01, FK-02, FK-03, FK-06 and SX-01 through SX-03 exposed the old logic. The regression cases passed.
- GREEN passed 127 cases across nine specs, including RC-09 with the three updated lists. The same nine specs passed with the projected kernel pages and exact kernel links.
- With the two wrong mode branches below, only SX-04 and FK-04 failed in the 30 scope-validation and fake-clock cases. The signal was still live where an abort was expected. The log was empty where `['woke']` was expected.
- `pnpm nx run kernel:typecheck --output-style=static` exited 0 on the GREEN logic before the link changes. `pnpm nx run tools:changed-lint --output-style=static` exited 0 with 10 files and 0 findings both before and after the kernel link and page changes. The independent blank-line baseline covered seven existing files with 0 findings.
- **Documentation blocker** — with the three projected kernel pages, `tools/scripts/test/doc-pages-current.spec.ts` failed 1 of 8 cases. DP-15 received missing-page findings including `packages/kernel/docs/fake-clock.md`, `packages/kernel/docs/scope.md`, `packages/kernel/docs/invalid-abandon-after-message.md`, `packages/kernel/docs/not-implemented.md`, `packages/kernel/docs/op-result.md`, `packages/kernel/docs/runnable-op.md` and `packages/kernel/docs/value-handlers.md`. The first two already have pages in test and core. The last five belong to the initial set covered by #2330. Generating every kernel export would violate DL-608.
- The full check, test-ID gate, vocabulary, clone and clean-room gates, API regeneration and execution of the Markdown samples remain unverified on this Base.

**Repeat the measurements**

Run each spec separately from its package folder with `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false` followed by its package-relative path. For the docs check use the same command in `tools` with `scripts/test/doc-pages-current.spec.ts`. Use the source and test blocks above and below, with the three generated lint lists. No separate probe script is needed.

1. For the first four specs use the RED stub, constants, index and test edits, retaining main’s validation logic and the branch’s original doc links. For the two negative controls run only the clock and scope-validation specs on GREEN with the substitutions below.
2. Run the nine specs on GREEN without the substitutions. For the page projection, change the three constant links to their kernel URLs and include the three pages with headings matching the constant names, summary from its doc block, a `dts` fence with the emitted literal declaration and the `## Examples` blocks above. Repeat the nine specs, changed-lint and the separate DP-15 suite. The projection models the required pages for measurement only. Commit generator output with the hand-written examples after the prerequisite lands.
3. Before freezing RED, verify both resolutions on PR #5182, run `pnpm test-ids` and rerun the four changed specs. Check the original IDs in the docs suite and KEX-01 on the entry title. Refresh the generated files and check DP-15, RC-09 and `pnpm nx run kernel:api-report`.
4. For criteria 1–7 run `pnpm nx test kernel` and `pnpm nx test core`. For criterion 8 also run `pnpm nx run tools:doc-pages --output-style=static -- --check --package kernel --package test --package core`, `pnpm nx run tools:doc-samples --output-style=static`, `pnpm nx run tools:changed-lint`, `pnpm nx run tools:jscpd`, the clean-room check with the upstream copy and `STUBS=error pnpm check`.

**Unconverted files** — none. Changed-lint reported zero findings.

<details>
<summary>Spec code (measured on the Base)</summary>

`packages/kernel/test/support/untyped-options.ts`:

```ts
export interface CountedValue {
  readonly value: object;
  readonly calls: () => number;
}

export function withOption(name: string, value: unknown, others: object = {}): object {
  const options = { ...others };
  Reflect.set(options, name, value);
  return options;
}

export function hostileObject(): CountedValue {
  let calls = 0;
  const convert = (): string => {
    calls += 1;
    return 'hostile';
  };
  return {
    value: { toString: convert, [Symbol.toPrimitive]: convert },
    calls: () => calls,
  };
}

export function changingOption(name: string, first: unknown, later: unknown): CountedValue {
  let calls = 0;
  const value = {};
  Reflect.defineProperty(value, name, {
    get: () => {
      calls += 1;
      return calls === 1 ? first : later;
    },
  });
  return { value, calls: () => calls };
}
```

`packages/kernel/test/describe-received.spec.ts`, the cases (inside `describe('kernel/describe-received', …)`):

```ts
it('[KDR-01] a string shows as its quoted value, the empty string too @DL-388', () => {
  expect(describeReceived('fast')).toBe("'fast'");
  expect(describeReceived('')).toBe("''");
});

it('[KDR-02] a number shows as its decimal text, including NaN and Infinity @DL-388', () => {
  expect(describeReceived(5)).toBe('5');
  expect(describeReceived(-1.5)).toBe('-1.5');
  expect(describeReceived(Number.NaN)).toBe('NaN');
  expect(describeReceived(Number.POSITIVE_INFINITY)).toBe('Infinity');
});

it('[KDR-03] null shows null, and every other value shows only its type @DL-388', () => {
  const rows: readonly (readonly [unknown, string])[] = [
    [null, 'null'],
    [undefined, 'undefined'],
    [true, 'boolean'],
    [1n, 'bigint'],
    [Symbol('x'), 'symbol'],
    [() => 'fast', 'function'],
    [['fast'], 'object'],
    [{}, 'object'],
  ];
  for (const [value, shown] of rows) {
    expect(describeReceived(value)).toBe(shown);
  }
});

it('[KDR-04] an object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
  const hostile = hostileObject();
  expect(describeReceived(hostile.value)).toBe('object');
  expect(hostile.calls()).toBe(0);
});
```

`packages/kernel/test/fake-clock.spec.ts`, the added code. `FK-04` and `FK-06` are the edits of the next RED round:

```ts
function refusedSleep(got: string): TypeError {
  return new TypeError(`fakeClock: sleep must be 'virtual' or 'real', got ${got}`);
}

it('[FK-01] an unknown sleep throws a TypeError that names sleep, both modes and the value, before now is checked @DL-388', () => {
  const rows: readonly (readonly [unknown, string])[] = [
    ['fast', "'fast'"],
    ['', "''"],
    ['Real', "'Real'"],
    [1, '1'],
    [true, 'boolean'],
    [null, 'null'],
    [{}, 'object'],
  ];
  for (const [value, got] of rows) {
    const build = (): FakeClock => fakeClock(withOption('sleep', value, { now: Number.NaN }));
    expect(build).toThrow(TypeError);
    expect(build).toThrow(refusedSleep(got));
  }
});

it('[FK-02] a sleep object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
  const hostile = hostileObject();
  expect(() => fakeClock(withOption('sleep', hostile.value))).toThrow(refusedSleep('object'));
  expect(hostile.calls()).toBe(0);
});

it('[FK-03] a sleep getter is read once and its first value decides @DL-388', () => {
  const options = changingOption('sleep', 'fast', 'real');
  expect(() => fakeClock(options.value)).toThrow(refusedSleep("'fast'"));
  expect(options.calls()).toBe(1);
});

it('[FK-04] [regression] an undefined, missing or virtual sleep wakes only when the clock moves @DL-388', async () => {
  expect(DEFAULT_FAKE_CLOCK_SLEEP).toBe('virtual');
  const clocks = [
    fakeClock(),
    fakeClock(withOption('sleep', undefined)),
    fakeClock({ sleep: 'virtual' }),
  ];
  for (const clock of clocks) {
    const log: string[] = [];
    const sleeping = record(clock, 1_000, log, 'woke');
    await flush();
    expect(log).toEqual([]);
    await clock.advance(1_000);
    expect(log).toEqual(['woke']);
    await sleeping;
  }
});

it('[FK-05] [regression] both modes still build a clock and still refuse a now of NaN with a RangeError @DL-388', () => {
  for (const mode of ['virtual', 'real'] as const) {
    expect(fakeClock({ sleep: mode }).now()).toBe(DEFAULT_FAKE_CLOCK_START);
    expect(() => fakeClock({ now: Number.NaN, sleep: mode })).toThrow(RangeError);
  }
});

it('[FK-06] an unknown sleep throws before the now getter is read @DL-388', () => {
  const options = changingOption('now', 0, 0);
  Reflect.set(options.value, 'sleep', 'fast');
  expect(() => fakeClock(options.value)).toThrow(refusedSleep("'fast'"));
  expect(options.calls()).toBe(0);
});
```

`FK-04` checks the log before it awaits the sleep. A sleep in real mode would still wait on the host at that point.

`packages/kernel/test/scope-validation.spec.ts`, the import block after the merge:

```ts
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { scope } from '../src/scope.ts';
import type { ScopeOptions } from '../src/scope.ts';
import type { Op, Task } from '../src/types.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { settledPlain } from './support/ops.ts';
import { NotFound } from './support/scope.ts';
import type { Db } from './support/scope.ts';
import { changingOption, hostileObject, withOption } from './support/untyped-options.ts';
```

The added code. `SX-04` is an edit of the next RED round:

```ts
function refusedOnExit(got: string): TypeError {
  return new TypeError(`scope: onExit must be 'abort' or 'join', got ${got}`);
}

it('[SX-01] an unknown onExit throws a TypeError that names onExit, both modes and the value, and the body never runs @DL-388', () => {
  const rows: readonly (readonly [unknown, string])[] = [
    ['detach', "'detach'"],
    ['', "''"],
    ['Join', "'Join'"],
    [5, '5'],
    [true, 'boolean'],
    [null, 'null'],
    [{}, 'object'],
  ];
  let called = false;
  const body = async (): Promise<number> => {
    called = true;
    return Promise.resolve(1);
  };
  for (const [value, got] of rows) {
    const build = (): unknown => scope(body, withOption('onExit', value));
    expect(build).toThrow(TypeError);
    expect(build).toThrow(refusedOnExit(got));
  }
  expect(called).toBe(false);
});

it('[SX-02] an onExit object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
  const hostile = hostileObject();
  const build = (): unknown =>
    scope(async () => Promise.resolve(1), withOption('onExit', hostile.value));
  expect(build).toThrow(refusedOnExit('object'));
  expect(hostile.calls()).toBe(0);
});

it('[SX-03] an onExit getter is read once and its first value decides @DL-388', () => {
  const options = changingOption('onExit', 'detach', 'join');
  expect(() => scope(async () => Promise.resolve(1), options.value)).toThrow(
    refusedOnExit("'detach'"),
  );
  expect(options.calls()).toBe(1);
});

it('[SX-04] [regression] an undefined or missing onExit aborts the scope signal as abort does, and join does not @DL-388', async () => {
  const rows: readonly (readonly [ScopeOptions | undefined, boolean])[] = [
    [undefined, true],
    [{}, true],
    [withOption('onExit', undefined), true],
    [{ onExit: 'abort' }, true],
    [{ onExit: 'join' }, false],
  ];
  for (const [options, aborted] of rows) {
    const signals: AbortSignal[] = [];
    const target = scope(async (group) => {
      signals.push(group.signal);
      return Promise.resolve(1);
    }, options);
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(signals.map((signal) => signal.aborted)).toEqual([aborted]);
  }
});
```

</details>

<details>
<summary>The wrong implementation of the measurements</summary>

In `scope`, on top of the GREEN:

```ts
const exit =
  given === undefined
    ? options !== undefined && 'onExit' in options
      ? 'join'
      : DEFAULT_ON_EXIT
    : given;
```

In `sleepsForReal`, on top of the GREEN:

```ts
if (value === undefined) {
  return false;
}
if (value === 'real' || value === DEFAULT_FAKE_CLOCK_SLEEP) {
  return true;
}
```

</details>

## 📐 Standards and patterns

- PC-122 and DL-388 require TypeError at the call. Follow #252 and #1565 for the message and the literal null text. Under EA-01 the owner decision supersedes the older RangeError expectation.
- PC-053 and PC-019 require a single read of each option. Criteria 3 and 4 cover hostile inputs. PC-042 preserves numeric RangeErrors. CC-15 requires the named exported default.
- DL-217 and DL-608 require the public doc blocks, exact page links and runnable samples. DL-292 keeps the helper internal.
- DL-138 and G8 PC-121 require meaningful names. SX-04 uses `group` for the callback and reads `group.signal`.
- ST-21 keeps this fix in one PR. Under ST-22 use `test(kernel)` for RED and `fix(kernel)` for GREEN. Write from DL-388 under the ST-46 clean-room rule.
- Unique IDs use KDR, FK and SX with `@DL-388` in each new title. A search for `\b(KDR|SX|FK)-[0-9]` across `*.spec.*` on this Base found no existing case. Retain the existing KEX-01.

## 🔍 Code review

Concentrate on criteria 3 and 4. Review the first read of each option, the rejection of null, the order before the body or time check, and the absence of object coercion. Confirm that all kernel-only links resolve to the exact export after #2330.

## ⚠️ Caveats and rollback

- A caller that caught RangeError for invalid `onExit` now sees TypeError. Invalid `sleep` now throws. The public `INVALID_ON_EXIT_MESSAGE` value becomes a prefix.
- #4959 moved the scope suite while the branch still targeted core. CI run 51995727932 on the old branch recorded three failures in core and seven in kernel. The refreshed RED simulation uses the kernel suite and adds FK-06.
- #274 also touches `packages/kernel/src/fake-clock.ts` and `packages/kernel/test/fake-clock.spec.ts`. Recheck anchors if it lands first. The new tests and samples avoid `pending`.
- Revert the PR to roll back the runtime, exports, tests and docs together.

## 🔗 Dependencies

This plan depends on #2330 for the original kernel-only pages and the filtered generator it requires. #825 and #2861 are closed. The [owner’s answer on #3180](https://github.com/better-effect/effect/issues/3180#issuecomment-8136520059) settled the page policy (DL-608). DL-388 (#2411) and G8 PC-122 govern the option checks. Related work includes #252, #1565, #274, #3530 and #4261.

## 📝 Links

Epic #1747 · Q302 in #252 · PR #5182 · source files linked above
