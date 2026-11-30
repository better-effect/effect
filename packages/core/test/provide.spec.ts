/*
# core/provide

Package `@better-effect/core`, unit `provide`: supply some deps to an op for exactly as long as it runs; the nearest provider wins.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/provide
  As a developer wiring ops
  I want to hand some dependencies to one op without touching its callers
  so that the override is visible only inside that op and the caller's deps are never changed.

  # Local fixtures
  #   readDeps = op<{ deps: { tag: string } }>()(async ({ deps }) => deps.tag)
  #   Deps objects are plain objects; specs keep a reference and compare identity and keys afterwards.
  #   "manual clock" is the local test clock (settable `now`).

  # ------------------------------------------------------------------ valid

  @B-Effect-coreconc01-10 @upstream:Effect.test.ts:471
  Scenario: a provided dep is visible inside the op
    Given an op that returns `deps.tag` and requires `{ tag: string }`
    When `provide(source, { tag: 'A' })` is run with no deps at all
    Then the result is `{ kind: 'ok', value: 'A' }`
    And the type of the provided op requires no deps (the spec calls `run` without a deps argument)

  @B-Context-coreother02-01 @B-Context-coreother02-02 @D-36 @Q-B-coreother02-01
  Scenario: the inner op sees the caller's deps plus the provided ones
    Given an op that returns `{ ...deps }` and requires `{ a: number; b: number }`
    When `provide(source, { b: 2 })` is run with deps `{ a: 1 }`
    Then the inner op saw an object whose keys are `a` and `b` with values 1 and 2

  @B-Context-coreother02-02 @D-36 @Q-B-coreother02-01 @upstream:Context.test.ts:317
  Scenario: on a shared key the provided value wins, every other key from both sides is kept
    Given an op returning a copy of its deps
    When `provide(source, { b: 'inner', c: 'only-inner' })` is run with deps `{ a: 'outer', b: 'outer' }`
    Then the inner op saw `{ a: 'outer', b: 'inner', c: 'only-inner' }`

  @B-Context-coreother02-02 @upstream:Context.test.ts:327
  Scenario: providing an empty object is transparent
    Given an op returning its deps object
    When `provide(source, {})` is run with deps D
    Then the inner op saw an object with exactly the keys and values of D
    And the result of an op that returns 1 is `ok(1)` whether or not it is wrapped

  @B-Context-coreother02-01 @upstream:Context.test.ts:25 @upstream:Context.test.ts:31
  Scenario: a key given again keeps working and leaving a key out is expressed in plain code
    Given deps `{ a: 1, b: 2 }`
    When `provide(source, { b: 20 })` is run
    Then the inner op saw `b === 20` and `a === 1`
    And when the caller instead derives `const { b, ...rest } = deps` and runs `source` with `rest`, the inner op sees no key `b`
    And in both cases the original deps object still holds `{ a: 1, b: 2 }`

  @B-Context-coreother02-02 @D-36 @Q-U-P02-32
  Scenario: extra keys in the provided object or in the caller's deps are accepted
    Given an op requiring `{ tag: string }`
    When `provide(source, { tag: 'A', unrelated: 99 })` is run with deps `{ other: true }`
    Then the result is `{ kind: 'ok', value: 'A' }`
    And the inner deps object also holds `unrelated` and `other` unchanged

  @B-Effect-coreconc01-10 @D-36
  Scenario: nested providers, the one nearest to the op wins
    Given an op returning `deps.tag`
    When `provide(provide(source, { tag: 'inner' }), { tag: 'outer' })` is run
    Then the result is `{ kind: 'ok', value: 'inner' }`
    And `provide(provide(source, { tag: 'a' }), { tag: 'b', extra: 1 })` still reports 'a' for `tag`

  @B-Effect-coreconc01-10 @D-36
  Scenario: an outer provider supplies what the inner one leaves out
    Given an op requiring `{ tag: string; n: number }` and returning both
    When `provide(provide(source, { tag: 'T' }), { n: 5 })` is run with no deps
    Then the result is `{ kind: 'ok', value: { tag: 'T', n: 5 } }`

  # ------------------------------------------------------------------ scoping

  @B-Effect-coreconc01-95 @upstream:Effect.test.ts:5628
  Scenario: the override lasts only while the inner op runs (required dep)
    Given `inner` returns `deps.n` and requires `{ n: number }`
    And an outer op with required dep `n` whose body reads `deps.n`, then runs `provide(inner, { n: deps.n + 1 })` with `use`, then reads `deps.n` again
    When it is run with deps `{ n: 1 }`
    Then the three readings are [1, 2, 1]

  @B-Effect-coreconc01-95 @upstream:Effect.test.ts:5642
  Scenario: the same holds for a dep with a default
    Given an outer op whose body reads `deps.n ?? 1`, runs `provide(inner, { n: (deps.n ?? 1) + 1 })` and reads `deps.n ?? 1` again
    When it is run with deps `{}` and again with deps `{ n: 10 }`
    Then the readings are [1, 2, 1] and [10, 11, 10]

  @B-Effect-coreconc01-10 @B-Effect-coreconc01-95
  Scenario: the override reaches ops started below the provided op
    Given `provide(parent, { tag: 'X' })` where `parent` uses a child op that reads `deps.tag` with `use`
    When it is run
    Then the child saw 'X'

  @B-Effect-coreconc01-10 @D-36
  Scenario: signal and clock of the caller are passed on unchanged
    Given a signal S and a manual clock set to 5000
    And an inner op that returns its `signal` and `now()`
    When `provide(source, { tag: 'A' })` is run with that context
    Then the inner op saw the same signal object S and `now() === 5000`

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:35 @upstream:DateTime.test.ts:45
  Scenario Outline: a time zone supplied through provide formats the fake instant
    Given an op that formats `now()` with `new Intl.DateTimeFormat('en-CA', { timeZone: deps.timeZone, dateStyle: 'short', timeStyle: 'long', hourCycle: 'h23' })` and returns the text parts (date, hour, offset name)
    And a manual clock set to <instant>
    When `provide(source, { timeZone: 'Pacific/Auckland' })` is run
    Then the formatted local date is <date> and the local hour is <hour>
    And running it with timeZone 'UTC' under the same clock gives the UTC wall time instead

    Examples:
      | instant (epoch ms)    | date       | hour |
      | 0                     | 1970-01-01 | 12   |
      | 2023-12-31T11:00:00Z  | 2024-01-01 | 00   |

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:83 @upstream:DateTime.test.ts:187
  Scenario: the zone is only an ordinary dep, so the offset of the zone follows the instant
    Given the same formatting op
    When it is run under the instants 2023-12-31T11:00:00Z (summer time in Auckland) and 2024-07-01T00:00:00Z (winter time)
    Then the reported offsets are +13 and +12 respectively

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:453 @upstream:DateTime.test.ts:463
  Scenario: the formatted value is the same however the zone dep is given
    Given deps `{ timeZone: 'Pacific/Auckland' }` given once by `provide` and once directly in the call to `run`
    When the formatting op is run both ways under the same manual clock
    Then both results are equal

  # ------------------------------------------------------------------ invalid / immutability

  @B-Context-coreother02-01 @upstream:Context.test.ts:17
  Scenario: the caller's deps object is never mutated
    Given a caller deps object D with keys `a`, `b` in that order, frozen with `Object.freeze` for the check
    When `provide(source, { b: 'new', c: 'added' })` is run with D
    Then no TypeError occurred
    And D is the same object, still has exactly keys `a`, `b` in that order and the original values
    And the inner deps object is a different object from D

  @B-Context-coreother02-01
  Scenario: the provided object is not mutated either
    Given a provided object P `{ tag: 'A' }` frozen with `Object.freeze`
    When `provide(source, P)` is run with deps `{ other: 1 }`
    Then P still has exactly the key `tag` with value 'A'
    And the same P can be used for a second run with different caller deps and gives the same inner `tag`

  @B-Effect-coreconc01-04 @upstream:Effect.test.ts:197
  Scenario: aborted before the inner op starts, the original deps are still seen afterwards
    Given an outer op with deps `{ value: 1 }` whose body awaits a gate, then runs `provide(inner, { value: 2 })` with `use`, and has a `finally` that records `deps.value`
    And a controller aborted while the body waits at the gate (the gate then opens)
    When the run is settled
    Then the outcome is aborted with the controller's reason
    And `inner` never started
    And the `finally` recorded 1
    And the original deps object still holds `{ value: 1 }`

  @B-Effect-coreconc01-04
  Scenario: a call made while the signal is already aborted never invokes the inner op
    Given a controller aborted with reason 'early' before the run
    When `provide(source, { value: 2 })` is called with that signal and settled
    Then the outcome is `{ kind: 'aborted', reason: 'early' }`
    And the inner op body was never invoked and the deps object given to the call is unchanged

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-10 @D-61
  Scenario: a defect of the inner op passes through
    Given an inner op that throws the error X
    When `provide(source, { tag: 'A' })` is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical instance

  @B-Effect-coreconc01-10
  Scenario: a typed failure of the inner op passes through unchanged
    Given an inner op that fails with the string 'bad'
    When `provide(source, { tag: 'A' })` is run
    Then the result is `{ kind: 'failure', error: 'bad' }`

  @B-Effect-coreconc01-95
  Scenario: building a provided op runs nothing and each run starts from the caller's deps
    Given a spy inner op
    When `provide(source, { n: 2 })` is built
    Then the spy was not called
    When it is run twice with deps `{ n: 1 }` and then `{ n: 100 }`
    Then the spy ran twice, saw `n === 2` both times, and each run's caller deps stayed as given
```

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { ok } from '../src/result.ts';
import { run } from '../src/run.ts';
import { provide } from '../src/provide.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';

// ---------------------------------------------------------------- local helpers

/** Local stand-in for settle (a later unit owns the real one): wraps an op into one that never fails. */
function settleOf<A, E, R extends object>(target: Op<A, E, R>): Op<Result<A, E>, never, R> {
  return async (deps, ctx) => {
    try {
      const result = await target(deps, ctx);
      return ok(result);
    } catch (thrown) {
      const signal = ctx?.signal;
      if (signal?.aborted === true && Object.is(thrown, signal.reason)) {
        return ok({ kind: 'aborted' as const, reason: thrown });
      }
      return ok({ kind: 'defect' as const, defect: thrown });
    }
  };
}

async function settle<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<Result<A, E>> {
  const result = await run(settleOf(target), {}, ctx);
  if (result.kind !== 'ok') {
    throw new Error('settle never fails');
  }
  return result.value;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

const readDeps = (): Op<string, never, { tag: string }> =>
  op<{ deps: { tag: string } }>('readDeps')(({ deps }) => Promise.resolve(deps.tag));

const copyDeps = (): Op<{ a: string; b: string }, never, { a: string; b: string }> =>
  op<{ deps: { a: string; b: string } }>('copyDeps')(({ deps }) => Promise.resolve({ ...deps }));

interface Zoned {
  readonly date: string;
  readonly hour: string;
  readonly offset: string;
}

/** Formats the run clock's instant in the time zone given by the dep `timeZone`. */
const formatNow = (): Op<Zoned, never, { timeZone: string }> =>
  op<{ deps: { timeZone: string } }>('formatNow')(({ deps, now }) => {
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: deps.timeZone,
      dateStyle: 'short',
      timeStyle: 'long',
      hourCycle: 'h23',
    });
    const parts = new Map<string, string>();
    for (const part of format.formatToParts(now())) {
      parts.set(part.type, part.value);
    }
    return Promise.resolve({
      date: `${parts.get('year') ?? ''}-${parts.get('month') ?? ''}-${parts.get('day') ?? ''}`,
      hour: parts.get('hour') ?? '',
      offset: parts.get('timeZoneName') ?? '',
    });
  });

// ---------------------------------------------------------------- spec

describe('core/provide', () => {
  // ---------------------------------------------------------------- valid

  it('[B-Effect-coreconc01-10] a provided dep is visible inside the op', async () => {
    const result = await run(provide(readDeps(), { tag: 'A' }));
    expect(result).toEqual({ kind: 'ok', value: 'A' });
  });

  it("[B-Context-coreother02-01] the inner op sees the caller's deps plus the provided ones", async () => {
    const source = op<{ deps: { a: number; b: number } }>('source')(({ deps }) =>
      Promise.resolve({ ...deps }),
    );
    const result = await run(provide(source, { b: 2 }), { a: 1 });
    expect(result.kind).toBe('ok');
    const seen = result.kind === 'ok' ? result.value : { a: 0, b: 0 };
    expect(Object.keys(seen).toSorted()).toEqual(['a', 'b']);
    expect(seen.a).toBe(1);
    expect(seen.b).toBe(2);
  });

  it('[B-Context-coreother02-02] on a shared key the provided value wins, every other key from both sides is kept', async () => {
    const callerDeps = { a: 'outer', b: 'outer' };
    const result = await run(provide(copyDeps(), { b: 'inner', c: 'only-inner' }), callerDeps);
    expect(result).toEqual({ kind: 'ok', value: { a: 'outer', b: 'inner', c: 'only-inner' } });
  });

  it('[B-Context-coreother02-02] providing an empty object is transparent', async () => {
    const given = { a: 'x', b: 'y' };
    const result = await run(provide(copyDeps(), {}), given);
    expect(result).toEqual({ kind: 'ok', value: { a: 'x', b: 'y' } });
    expect(Object.keys(result.kind === 'ok' ? result.value : {})).toEqual(Object.keys(given));
    const plain = op('plain')(() => Promise.resolve(1));
    expect(await run(plain)).toEqual({ kind: 'ok', value: 1 });
    expect(await run(provide(plain, {}))).toEqual({ kind: 'ok', value: 1 });
  });

  it('[B-Context-coreother02-01] a key given again keeps working and leaving a key out is expressed in plain code', async () => {
    const source = op<{ deps: { a: number; b?: number } }>('source')(({ deps }) =>
      Promise.resolve({ ...deps }),
    );
    const original = { a: 1, b: 2 };
    const overridden = await run(provide(source, { b: 20 }), original);
    expect(overridden).toEqual({ kind: 'ok', value: { a: 1, b: 20 } });
    const { b: left, ...rest } = original;
    expect(left).toBe(2);
    const withoutB = await run(source, rest);
    expect(withoutB).toEqual({ kind: 'ok', value: { a: 1 } });
    expect(Object.keys(withoutB.kind === 'ok' ? withoutB.value : {})).not.toContain('b');
    expect(original).toEqual({ a: 1, b: 2 });
  });

  it("[B-Context-coreother02-02] extra keys in the provided object or in the caller's deps are accepted", async () => {
    const seenDeps: object[] = [];
    const source = op<{ deps: { tag: string } }>('source')(({ deps }) => {
      seenDeps.push(deps);
      return Promise.resolve(deps.tag);
    });
    const callerDeps = { other: true };
    const result = await run(provide(source, { tag: 'A', unrelated: 99 }), callerDeps);
    expect(result).toEqual({ kind: 'ok', value: 'A' });
    expect(seenDeps.length).toBe(1);
    expect(seenDeps[0]).toEqual({ other: true, tag: 'A', unrelated: 99 });
    expect(callerDeps).toEqual({ other: true });
  });

  it('[B-Effect-coreconc01-10] nested providers, the one nearest to the op wins', async () => {
    const nested = provide(provide(readDeps(), { tag: 'inner' }), { tag: 'outer' });
    expect(await run(nested)).toEqual({ kind: 'ok', value: 'inner' });
    const withExtra = provide(provide(readDeps(), { tag: 'a' }), { tag: 'b', extra: 1 });
    expect(await run(withExtra)).toEqual({ kind: 'ok', value: 'a' });
  });

  it('[B-Effect-coreconc01-10] an outer provider supplies what the inner one leaves out', async () => {
    const source = op<{ deps: { tag: string; n: number } }>('source')(({ deps }) =>
      Promise.resolve({ tag: deps.tag, n: deps.n }),
    );
    const result = await run(provide(provide(source, { tag: 'T' }), { n: 5 }));
    expect(result).toEqual({ kind: 'ok', value: { tag: 'T', n: 5 } });
  });

  // ---------------------------------------------------------------- scoping

  it('[B-Effect-coreconc01-95] the override lasts only while the inner op runs (required dep)', async () => {
    const inner = op<{ deps: { n: number } }>('inner')(({ deps }) => Promise.resolve(deps.n));
    const outer = op<{ deps: { n: number } }>('outer')(async ({ deps, use }) => {
      const before = deps.n;
      const during = await use(provide(inner, { n: deps.n + 1 }));
      const after = deps.n;
      return [before, during, after];
    });
    const result = await run(outer, { n: 1 });
    expect(result).toEqual({ kind: 'ok', value: [1, 2, 1] });
  });

  it('[B-Effect-coreconc01-95] the same holds for a dep with a default', async () => {
    const inner = op<{ deps: { n?: number } }>('inner')(({ deps }) => Promise.resolve(deps.n ?? 1));
    const outer = op<{ deps: { n?: number } }>('outer')(async ({ deps, use }) => {
      const before = deps.n ?? 1;
      const during = await use(provide(inner, { n: (deps.n ?? 1) + 1 }));
      const after = deps.n ?? 1;
      return [before, during, after];
    });
    expect(await run(outer, {})).toEqual({ kind: 'ok', value: [1, 2, 1] });
    expect(await run(outer, { n: 10 })).toEqual({ kind: 'ok', value: [10, 11, 10] });
  });

  it('[B-Effect-coreconc01-10] the override reaches ops started below the provided op', async () => {
    const child = readDeps();
    const parent = op<{ deps: { tag: string } }>('parent')(({ use }) => use(child));
    expect(await run(provide(parent, { tag: 'X' }))).toEqual({ kind: 'ok', value: 'X' });
  });

  it('[B-Effect-coreconc01-10] signal and clock of the caller are passed on unchanged', async () => {
    const seen: { signal?: AbortSignal; at?: number } = {};
    const source = op<{ deps: { tag: string } }>('source')(({ signal, now }) => {
      seen.signal = signal;
      seen.at = now();
      return Promise.resolve('done');
    });
    const controller = new AbortController();
    const result = await run(
      provide(source, { tag: 'A' }),
      {},
      { signal: controller.signal, clock: manualClock(5000) },
    );
    expect(result).toEqual({ kind: 'ok', value: 'done' });
    expect(Object.is(seen.signal, controller.signal)).toBe(true);
    expect(seen.at).toBe(5000);
  });

  const instants = [
    { instant: 0, label: '0', date: '1970-01-01', hour: '12' },
    {
      instant: Date.parse('2023-12-31T11:00:00Z'),
      label: '2023-12-31T11:00:00Z',
      date: '2024-01-01',
      hour: '00',
    },
  ] as const;
  for (const row of instants) {
    it(`[B-DateTime-coreother02-03] a time zone supplied through provide formats the fake instant (${row.label})`, async () => {
      const clock = manualClock(row.instant);
      const zoned = await run(
        provide(formatNow(), { timeZone: 'Pacific/Auckland' }),
        {},
        { clock },
      );
      expect(zoned.kind).toBe('ok');
      expect(zoned.kind === 'ok' ? zoned.value.date : '').toBe(row.date);
      expect(zoned.kind === 'ok' ? zoned.value.hour : '').toBe(row.hour);
      const utc = await run(provide(formatNow(), { timeZone: 'UTC' }), {}, { clock });
      expect(utc.kind === 'ok' ? utc.value.offset : '').toBe('UTC');
      expect(utc.kind === 'ok' ? utc.value.date : '').not.toBe('');
      expect(utc.kind === 'ok' ? `${utc.value.date} ${utc.value.hour}` : '').not.toBe(
        `${row.date} ${row.hour}`,
      );
    });
  }

  it('[B-DateTime-coreother02-03] the zone is only an ordinary dep, so the offset of the zone follows the instant', async () => {
    const summer = await run(
      provide(formatNow(), { timeZone: 'Pacific/Auckland' }),
      {},
      { clock: manualClock(Date.parse('2023-12-31T11:00:00Z')) },
    );
    const winter = await run(
      provide(formatNow(), { timeZone: 'Pacific/Auckland' }),
      {},
      { clock: manualClock(Date.parse('2024-07-01T00:00:00Z')) },
    );
    expect(summer.kind === 'ok' ? summer.value.offset : '').toContain('+13');
    expect(winter.kind === 'ok' ? winter.value.offset : '').toContain('+12');
  });

  it('[B-DateTime-coreother02-03] the formatted value is the same however the zone dep is given', async () => {
    const instant = Date.parse('2023-12-31T11:00:00Z');
    const viaProvide = await run(
      provide(formatNow(), { timeZone: 'Pacific/Auckland' }),
      {},
      { clock: manualClock(instant) },
    );
    const direct = await run(
      formatNow(),
      { timeZone: 'Pacific/Auckland' },
      { clock: manualClock(instant) },
    );
    expect(viaProvide.kind).toBe('ok');
    expect(viaProvide).toEqual(direct);
  });

  // ---------------------------------------------------------------- invalid / immutability

  it("[B-Context-coreother02-01] the caller's deps object is never mutated", async () => {
    const callerDeps = Object.freeze({ a: 'old-a', b: 'old-b' });
    const seen: object[] = [];
    const source = op<{ deps: { a: string; b: string } }>('source')(({ deps }) => {
      seen.push(deps);
      return Promise.resolve({ ...deps });
    });
    const result = await run(provide(source, { b: 'new', c: 'added' }), callerDeps);
    expect(result).toEqual({ kind: 'ok', value: { a: 'old-a', b: 'new', c: 'added' } });
    expect(Object.keys(callerDeps)).toEqual(['a', 'b']);
    expect(callerDeps).toEqual({ a: 'old-a', b: 'old-b' });
    expect(seen.length).toBe(1);
    expect(seen[0]).not.toBe(callerDeps);
  });

  it('[B-Context-coreother02-01] the provided object is not mutated either', async () => {
    const provided = Object.freeze({ tag: 'A' });
    const first = await run(provide(readDeps(), provided), { other: 1 });
    expect(first).toEqual({ kind: 'ok', value: 'A' });
    expect(Object.keys(provided)).toEqual(['tag']);
    expect(provided.tag).toBe('A');
    const second = await run(provide(readDeps(), provided), { different: 'caller' });
    expect(second).toEqual({ kind: 'ok', value: 'A' });
    expect(Object.keys(provided)).toEqual(['tag']);
  });

  it('[B-Effect-coreconc01-04] aborted before the inner op starts, the original deps are still seen afterwards', async () => {
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const reason = { why: 'stop' };
    let innerStarted = false;
    let recorded: number | undefined;
    const inner = op<{ deps: { value: number } }>('inner')(() => {
      innerStarted = true;
      return Promise.resolve(0);
    });
    const callerDeps = { value: 1 };
    const outer = op<{ deps: { value: number } }>('outer')(async ({ deps, use }) => {
      try {
        await gate.promise;
        return await use(provide(inner, { value: 2 }));
      } finally {
        recorded = deps.value;
      }
    });
    const pending = run(settleOf(outer), callerDeps, { signal: controller.signal });
    await flush();
    controller.abort(reason);
    gate.resolve(undefined);
    const settled = await pending;
    await flush();
    expect(settled.kind).toBe('ok');
    const outcome = settled.kind === 'ok' ? settled.value : undefined;
    expect(outcome?.kind).toBe('aborted');
    expect(outcome?.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
    expect(innerStarted).toBe(false);
    expect(recorded).toBe(1);
    expect(callerDeps).toEqual({ value: 1 });
  });

  it('[B-Effect-coreconc01-04] a call made while the signal is already aborted never invokes the inner op', async () => {
    const controller = new AbortController();
    controller.abort('early');
    let invoked = 0;
    // A hand-written op does not check the signal itself, so provide has to.
    const handWritten: Op<number, never, { value: number }> = () => {
      invoked += 1;
      return Promise.resolve(ok(1));
    };
    const callerDeps = {};
    const outcome = await settle(provide(handWritten, { value: 2 }), { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'early' });
    expect(invoked).toBe(0);
    const direct = await run(settleOf(provide(handWritten, { value: 2 })), callerDeps, {
      signal: controller.signal,
    });
    expect(direct.kind).toBe('ok');
    expect(callerDeps).toEqual({});
  });

  // ---------------------------------------------------------------- exceptional

  it('[B-Effect-coreconc01-10] a defect of the inner op passes through', async () => {
    const x = new Error('X');
    const inner = op<{ deps: { tag: string } }>('inner')(() => Promise.reject(x));
    const outcome = await settle(provide(inner, { tag: 'A' }));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, x)).toBe(true);
  });

  it('[B-Effect-coreconc01-10] a typed failure of the inner op passes through unchanged', async () => {
    const inner: Op<never, string, { tag: string }> = op<{
      errors: string;
      deps: { tag: string };
    }>('inner')(({ fail }) => fail('bad'));
    const result = await run(provide(inner, { tag: 'A' }));
    expect(result).toEqual({ kind: 'failure', error: 'bad' });
  });

  it("[B-Effect-coreconc01-95] building a provided op runs nothing and each run starts from the caller's deps", async () => {
    const seen: (number | undefined)[] = [];
    const source = op<{ deps: { n: number } }>('source')(({ deps }) => {
      seen.push(deps.n);
      return Promise.resolve(deps.n);
    });
    const provided = provide(source, { n: 2 });
    expect(seen.length).toBe(0);
    const first = { n: 1 };
    const second = { n: 100 };
    expect(await run(provided, first)).toEqual({ kind: 'ok', value: 2 });
    expect(await run(provided, second)).toEqual({ kind: 'ok', value: 2 });
    expect(seen).toEqual([2, 2]);
    expect(first).toEqual({ n: 1 });
    expect(second).toEqual({ n: 100 });
  });
});
