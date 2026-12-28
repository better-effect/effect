import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../src/catalogue.ts';

type Row = readonly [rule: string, messageId: string, what: string, fix: string];

const CALLBACK = 'Effect.callback is replaced by a Promise executor inside an airlock';
const CACHE = 'Cache maintenance is a member of the memoised function';
const CLOCK = 'TestClock moves with async mover calls';
const TAG = 'A failure is told apart by `name`, not by the old `_tag` field';

const ROWS: readonly Row[] = [
  [
    'migrate-promise-interop',
    'autoCallback',
    CALLBACK,
    'Write `new Promise((resolve) => { ... })` in an `airlock` and call `resolve(value)` where the callback resumes; see `#promise-interop`',
  ],
  [
    'migrate-promise-interop',
    'autoCallbackFailure',
    CALLBACK,
    'Write `new Promise((resolve, reject) => { ... })` in an `airlock`, call `reject(error)` where the callback fails and return that error from `classify`; see `#promise-interop`',
  ],
  [
    'migrate-promise-interop',
    'autoCallbackDefect',
    CALLBACK,
    'Write `new Promise((resolve, reject) => { ... })` in an `airlock`, call `reject(cause)` where the callback dies and rethrow it in `classify`; see `#promise-interop`',
  ],
  ['migrate-cache', 'autoCacheMember', CACHE, 'Call `cache.invalidate(key)`; see `#cache-memo`'],
  ['migrate-cache', 'autoCacheClear', CACHE, 'Call `cache.clear()`; see `#cache-memo`'],
  ['migrate-time', 'autoClockMover', CLOCK, 'Write `await clock.advance(ms)`; see `#time`'],
  ['migrate-time', 'autoClockSet', CLOCK, 'Write `await clock.setTime(time)`; see `#time`'],
  [
    'migrate-combinators',
    'autoOp',
    'A standalone value is an op',
    "Write `op('loadLimit')(async () => value)`; see `#combinators`",
  ],
  [
    'migrate-combinators',
    'autoOpFailure',
    'A standalone failure is an op',
    "Write `op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))`; see `#combinators`",
  ],
  [
    'migrate-combinators',
    'autoOpDefect',
    'A standalone defect is an op',
    "Write `op('stopOnBadConfig')(async () => { throw e; })`; see `#combinators`",
  ],
  [
    'migrate-tagged-error',
    'autoErrorTagRead',
    TAG,
    "Compare `name` in place of `_tag`, as in `e.name === 'Name'`; see `#tagged-errors`",
  ],
  [
    'migrate-tagged-error',
    'autoErrorTagSwitch',
    TAG,
    'Switch on `name` in place of `_tag`, as in `switch (e.name)`; see `#tagged-errors`',
  ],
  [
    'migrate-gen',
    'autoEffectType',
    'The Effect type has a counterpart',
    'Replace the Effect type with `Op<A, E, R>`; see `#generators`',
  ],
  [
    'migrate-gen',
    'autoValueType',
    'The Effect success type has a counterpart',
    'Replace it with `ValueOf<typeof job>`; see `#generators`',
  ],
  [
    'migrate-gen',
    'autoErrorType',
    'The Effect error type has a counterpart',
    'Replace it with `ErrorOf<typeof job>`; see `#generators`',
  ],
  [
    'migrate-gen',
    'autoDepsType',
    'The Effect services type has a counterpart',
    'Replace it with `Deps<typeof job>`; see `#generators`',
  ],
  [
    'no-ambient-clock',
    'ambientClock',
    '`Date.now` and `new Date` inside an op cannot be controlled in tests',
    'Read the time with `now()` from the op context',
  ],
  [
    'no-ambient-clock',
    'ambientTimer',
    '`setTimeout` and `setInterval` inside an op cannot be controlled in tests',
    'Replace the timer with `await sleep(ms)` from the op context',
  ],
  [
    'no-ambient-clock',
    'ambientRandom',
    '`Math.random` inside an op cannot be controlled in tests',
    'Replace `Math.random()` with `random()` from the op context',
  ],
  [
    'no-undisposed-handle',
    'requireUsing',
    'A permit is bound with `const`, so it is never released',
    'Declare it with `using`, as in `using x = ...`',
  ],
  [
    'no-undisposed-handle',
    'requireAwaitUsing',
    'A resource or lease is bound with `const`, so it is never released',
    'Declare it with `await using`, as in `await using x = ...`',
  ],
  [
    'no-effect-data-shape',
    'optionDataShape',
    "An object or comparison uses the Effect Option shape (`_tag` of `'Some'` or `'None'`), but better-effect uses plain data",
    'Use `T | undefined` for the value that can be missing',
  ],
  [
    'no-effect-data-shape',
    'resultDataShape',
    "An object or comparison uses an Effect outcome shape (`_tag` of `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
    'Use a `Result`, built with `ok(value)` and `err(error)`',
  ],
];

describe('one message id per location', () => {
  for (const [rule, messageId, what, fix] of ROWS) {
    it(`[MPL-01] ${rule}.${messageId} names the one action of its location`, () => {
      expect(rowOf(rule)?.messages[messageId]).toStrictEqual({ what, fix });
    });
  }

  it('[MPL-2922-01] no-effect-data-shape has no id for both shapes', () => {
    expect(Object.keys(rowOf('no-effect-data-shape')?.messages ?? {})).not.toContain(
      'effectDataShape',
    );
  });
});
