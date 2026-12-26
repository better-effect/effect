import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-ambient-clock',
    kind: 'enforce',
    goal: 'Time and randomness come from the op context, and IDs from the `ids` dep (G2)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      ambientClock: {
        what: '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests',
        fix: 'Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context',
      },
      ambientUUID: {
        what: '`crypto.randomUUID` inside an op makes an ID that tests cannot predict',
        fix: 'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomUUID()`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
      },
      ambientRandomBytes: {
        what: '`crypto.getRandomValues` inside an op makes random bytes that tests cannot predict',
        fix: 'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomBytes(length)` for a new `Uint8Array`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
      },
      useNow: {
        what: 'The op context has a clock that tests can control',
        fix: 'Use `now()` from the op context',
      },
      useRandom: {
        what: 'The op context has a random source that tests can seed',
        fix: 'Use `random()` from the op context',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
