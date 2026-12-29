import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';

export const RESOURCE_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-ambient-clock',
      goal: 'Time and randomness come from the op context, and IDs from the `ids` dep (G2)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        ambientClock: [
          '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests',
          'Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context',
        ],
        ambientUUID: [
          '`crypto.randomUUID` inside an op makes an ID that tests cannot predict',
          'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomUUID()`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
        ],
        ambientRandomBytes: [
          '`crypto.getRandomValues` inside an op makes random bytes that tests cannot predict',
          'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomBytes(length)` for a new `Uint8Array`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
        ],
        useNow: [
          'The op context has a clock that tests can control',
          'Use `now()` from the op context',
        ],
        useRandom: [
          'The op context has a random source that tests can seed',
          'Use `random()` from the op context',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-undisposed-handle',
      goal: 'Resources, leases and permits are released (G4)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      renamedFrom: 'require-using',
      status: 'built',
      messages: {
        requireUsing: [
          'A resource, lease or permit is bound with `const`, so it is never released',
          'Use `await using x = ...` for a resource and a lease, and `using x = ...` for a permit',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-suspicious-duration',
      goal: 'Durations are written in milliseconds (QG-14)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        suspiciousDuration: [
          'A number under 50 is passed as milliseconds, which is almost always seconds',
          'Write the value in ms, for example `30_000`',
        ],
        toMilliseconds: [
          'The number reads as seconds',
          'Replace it with the value in milliseconds, for example `30_000`',
        ],
        markMilliseconds: [
          'The number is meant in milliseconds',
          'Add the unit comment `/* ms */` right after the number',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-escaping-lease-value',
      goal: 'Lease values stay inside the lease block (G4)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        escapingLeaseValue: [
          '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
          'Keep every use of `lease.value` inside the lease block',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unannotated-factory',
      goal: 'Wire factories are typed so the chain infers (G2)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        unannotatedFactory: [
          'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain',
          'Add `satisfies Factories<AppDeps>` to the map',
        ],
        addSatisfies: [
          'The map has no type that anchors inference of its factories',
          'Add `satisfies Factories<AppDeps>` after the map',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-result-in-factory',
      goal: 'Factories return the dependency itself (G2)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        resultInFactory: [
          'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself',
          'Use `fail` of the factory context to raise the failure instead of returning a `Result`',
        ],
        opInFactory: [
          'A `wire` factory returns an op, which would be stored as the dependency and never run',
          'Run it with `await use(op)` of the factory context and return its value',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-handle-in-op-body',
      goal: 'Handles are created once, not per run (G7)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        handleInOpBody: [
          '`memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache',
          'Create it once in a `wire` factory',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-retry-if',
      docRow: 'lint-and-tooling-plan §3.1 #21',
      goal: 'Failures are retried through `retryOnError`, values through `retryIf` (QG-12, type-aware)',
      severity: 'error',
      needs: 'types',
      fix: 'fix',
      engine: 'l2',
      letter: 'R',
      messages: {
        retryIfTakesError: [
          '`retryIf` decides on the returned value, but the types show this predicate takes the error',
          'Rename the key to `retryOnError`',
        ],
        retryIfDoesNotFitRetryOnError: [
          '`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`',
          'Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a `boolean`',
        ],
        retryOnErrorAlreadySet: [
          '`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set',
          'Move this check into `retryOnError` and remove `retryIf`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unfiltered-retry',
      docRow: 'lint-and-tooling-plan §3.1 #22',
      goal: 'Retries skip permanent failures (G1)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        unfilteredRetry: [
          '`retry` without `retryOnError` retries permanent failures such as `NotFound`',
          'Add `retryOnError` with the names of the transient errors',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unbounded-repeat',
      goal: 'Repeats are bounded (G3)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        unboundedRepeat: [
          '`repeat` has no `times` and no `until`, so only the signal can end it',
          'Add `times` to the repeat options',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unbounded-capacity',
      goal: 'Capacities are finite (G5)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      messages: {
        unboundedCapacity: [
          '`Infinity` capacity on a channel, topic or semaphore hides a memory risk',
          'Replace `Infinity` with a number',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-use-in-stream-callback',
      goal: 'Stream callbacks return ops (G3)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      messages: {
        useInStreamCallback: [
          '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
          'return the op instead of calling `use`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-throwing-parse',
      goal: 'Bad input is a typed failure (G1)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        throwingParse: [
          '`v.parse` throws, so bad input becomes a defect',
          'Use `await use(decode(schema)(input))` to get a typed `ParseError`',
        ],
        useDecode: [
          'A typed `ParseError` replaces the thrown library error',
          'Use `await use(decode(schema)(input))`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-leaked-secret',
      goal: 'Secrets are revealed only at the boundary',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        leakedSecret: [
          '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret',
          'call `reveal` only at the last step, at the boundary that needs the raw value',
        ],
        revealOutsideBoundary: [
          '`reveal(...)` is called in a file that is not listed in `allowRevealIn`',
          'move the `reveal(...)` call into a file listed in `allowRevealIn`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unlisted-secret',
      goal: 'Secret paths are listed in the config schema',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'S',
      messages: {
        unlistedSecret: [
          'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it',
          'add the path to `config(..., { secrets })`',
        ],
        addSecretPath: [
          'The path `{{path}}` is missing from the `secrets` option',
          'add it to `secrets`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-dynamic-span-name',
      goal: 'Span names have low cardinality (QG-02)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      messages: {
        dynamicSpanName: [
          'A span name is built at run time, so cardinality explodes in the tracing backend',
          'use a literal name and put ids in `attributes`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unmapped-failure',
      goal: 'Every failure tag has a mapping entry (G1)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'l2',
      letter: 'R',
      messages: {
        widenedFailures: [
          '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check',
          'remove the `as any` cast and add the missing tag entry to `failures`',
        ],
      },
      status: 'built',
    }),
  ),
]);
