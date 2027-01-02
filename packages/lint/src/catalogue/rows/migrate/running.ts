import type { CatalogueRow } from '../../row-types.ts';
import { migrate } from '../factory.ts';

export const RUNNING_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    migrate('migrate-run', 'Effect run entry points become run and its result kinds', 'fix', {
      autoRun: [
        "Effect's runner rejects on failure, while `run` never rejects",
        'Write `unwrap(await run(op, deps))` where the caller relied on the rejection; see `#running`',
      ],
      autoRunExit: [
        'The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`',
        'Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`',
      ],
      autoRunFactoryDeps: [
        'A factory map is not a deps object',
        'Create the deps with `wire(map)` and run the op with them; see `#running`',
      ],
      autoRunProvide: [
        '`run` takes the deps as its second argument',
        'Write `run(op, deps)` instead of providing them with `Effect.provide`; see `#running`',
      ],
      fallbackLayerList: [
        'The layer list in `Effect.provide` cannot supply a deps object',
        'Pass the built services by hand in `provide(op, { db, log })`; see `#running`',
      ],
      autoRunSyncUnwrap: [
        'The operand of the synchronous runner is already a plain function',
        'Replace the synchronous runner call with a direct call, as in `fn()`; see `#running`',
      ],
      fallbackExitUsage: [
        'This use of the exit value has no automatic rewrite',
        'Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#running`',
      ],
      fallbackFlipTag: [
        'The flipped failure is not awaited where it is run, so no failure read can be written',
        "Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`",
      ],
      fallbackRunSync: [
        'An op is async and cannot be run synchronously',
        'Make the caller async and write `unwrap(await run(op, {}))`; see `#running`',
      ],
      autoPluginTest: [
        'The migration removes the `@effect/vitest` plugin that runs this test',
        'Write a plain `it` that holds `assertOk(await run(program, deps, { clock }))`; see `#running`',
      ],
      autoPluginImport: [
        'This file uses no form of the `@effect/vitest` plugin, only names of the runner',
        'Import these names from `vitest`; see `#running`',
      ],
      fallbackPluginTest: [
        'The plugin form `{{form}}` has no automatic rewrite',
        'Write it by hand with `it` and the hooks of `vitest`; see `#running`',
      ],
      fallbackRunFork: [
        '`run` has no background fork',
        'Run the op inside `scope` with `s.spawn`; see `#running`',
      ],
      pendingInner: [
        'The operand is still an `Effect.gen`',
        'Keep this call as it is, because `migrate-gen` converts the operand first, then run this rule again',
      ],
    }),
  ),
  Object.freeze(
    migrate('migrate-promise-interop', 'Promise lifters become inline airlock calls', 'fix', {
      autoAirlock: [
        "Effect's promise lifters have no counterpart",
        'Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`',
      ],
      autoCallback: [
        'Effect.callback is replaced by a Promise executor inside an airlock',
        'Call `resolve` for a value and `reject` for an error, and classify tagged failures; see `#promise-interop`',
      ],
      noteSignal: [
        'The cancellation signal is not passed to `{{name}}`',
        'Add `{ signal }` to the call, and take `signal` in the callback, to cancel the real request; see `#promise-interop`',
      ],
      fallbackResumeEffect: [
        '`resume` receives an effect that is not a plain succeed, fail or die',
        'Call `resolve` with the value yourself inside the executor; see `#promise-interop`',
      ],
      fallbackCatchEffect: [
        'The catch mapping returns an effect, but `classify` must return an error value',
        'Return the error object itself from `classify`; see `#promise-interop`',
      ],
      fallbackFinalizer: [
        'The callback returns a finalizer that is not `Effect.sync`',
        "Add `signal.addEventListener('abort', cleanup)` by hand; see `#promise-interop`",
      ],
    }),
  ),
  Object.freeze(
    migrate(
      'migrate-concurrency',
      'All, race, timeout and fork calls become their better-effect forms',
      'fix',
      {
        autoAll: [
          'Effect runs this one at a time unless told otherwise, while `all` is concurrent by default',
          'Pass `concurrency` explicitly, where `1` keeps the old behaviour; see `#concurrency`',
        ],
        autoAny: [
          "Effect's `race` returns the first success, which is `any` here, while our `race` returns the first to settle",
          'Use `any([...])`; see `#concurrency`',
        ],
        autoTimeout: [
          '`timeout` takes milliseconds and waits for the aborted operation to stop',
          'Pass a number and, for a fallback, `{ orElse }`; see `#timeout`',
        ],
        autoScope: [
          'A forked fiber is a child of a `scope`',
          "Spawn it with `s.spawn` inside `scope(..., { onExit: 'abort' })`; see `#concurrency`",
        ],
        autoSemaphore: [
          'A semaphore permit must stay held until the guarded work settles',
          'Write `using permit = await sem.acquire({ permits, signal })` in a block around `await use(work)`; see `#concurrency`',
        ],
        pendingSemaphoreImport: [
          'This file has no import that selects the source of `semaphore`',
          'Run `migrate-imports` with `migrate-concurrency` to select the sync import; see `#concurrency`',
        ],
        manualSemaphore: [
          'The semaphore `{{name}}` cannot be migrated because {{reason}}',
          'Rewrite the uses of `{{name}}` by hand with `semaphore(capacity)` from `@better-effect/sync`; see `#concurrency`',
        ],
        autoGate: [
          'A latch is a gate with plain methods, where only the wait is async',
          'Write `gate({ startOpen })`, call its methods directly, and wait with `await g.wait({ signal })`; see `#concurrency`',
        ],
        pendingGateImport: [
          'This file has no import that selects the source of `gate`',
          'Run `migrate-imports` with `migrate-concurrency` to add `gate` in the configured style before rewriting the latch',
        ],
        manualGate: [
          'The latch `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}',
          'Rewrite each use of `{{name}}` by hand with `gate` from `@better-effect/sync`; see `#concurrency`',
        ],
        fallbackTimeoutFallback: [
          'The `orElse` fallback is not a plain value',
          'Rewrite it by hand as `() => value`; see `#timeout`',
        ],
        fallbackTimeoutShape: [
          'This timeout has a shape without an automatic rewrite',
          'Write `timeout(op, ms, { orElse })` by hand with the duration in milliseconds; see `#timeout`',
        ],
        fallbackFiber: [
          'The fiber escapes this block (stored, returned or passed on)',
          'Write the child with `scope` and `s.spawn` yourself; see `#concurrency`',
        ],
        fallbackConcurrency: [
          'This option has no direct counterpart',
          'Write the concurrency by hand, because `allSettled` has a different result shape; see `#concurrency`',
        ],
        pendingInner: [
          'An argument still holds an Effect call that another migration rule rewrites first',
          'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate(
      'migrate-schedule',
      'Retry and repeat schedules become retry and repeat options',
      'fix',
      {
        autoRetry: [
          "Effect's schedule options map to explicit `retry` options",
          'Write `times`, `delay` and `retryOnError` in the retry options; see `#retry`',
        ],
        autoRetryIdempotent: [
          'A retry around a deadline needs the `idempotent` mark',
          'Add the `idempotent` mark to the call after you check that it is safe to repeat; see `#retry`',
        ],
        autoRepeat: [
          "Effect's `repeat` options map to `repeat(op, { times, delay })`",
          'Write `repeat(op, { times, delay })` with the count and the wait; see `#retry`',
        ],
        suggestRetryOnValue: [
          'A fake error forces this retry',
          'Use `retryIf` on the value and delete the fake error; see `#retry-on-value`',
        ],
        retryOnValue: [
          'The check retries through an error',
          'Rewrite the check into `retryIf` on the value',
        ],
        fallbackSchedule: [
          'This schedule has no `retry` counterpart yet',
          'Write `times` and `delay` in the retry options by hand; see `#retry`',
        ],
        fallbackPredicate: [
          'The predicate `{{predicate}}` cannot be read as a choice between error classes, and a wrong guess could stop a retry that is needed',
          "Give the failures that are safe to retry a class of their own by hand, and name it, as in `retryOnError: ['Unavailable']`; see `#retry`",
        ],
        fallbackDuration: [
          'This duration is not a constant',
          'Pass the number of milliseconds as `delay`, computed by hand; see `#retry`',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate('migrate-cache', 'Caches become memoised factories', 'fix', {
      autoMemo: [
        "Effect's cache object becomes a memoised factory",
        'Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit; see `#cache-memo`',
      ],
      autoMemoHoist: [
        'A cache made inside an op is built again on every run',
        'Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`',
      ],
      autoCacheGet: [
        '`Cache.get` is a call of the memoised function',
        'Call `cache(key)`; see `#cache-memo`',
      ],
      autoCacheMember: [
        'Cache maintenance is a member of the memoised function',
        'Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`',
      ],
      fallbackTtl: [
        'This TTL reads more than the Result of the load',
        'Write `ttl: (result, key) => ms` by hand and read `result.kind` first; see `#cache-memo`',
      ],
      fallbackCacheMember: [
        '`set` and `refresh` have no counterpart on `memo`',
        'Call `invalidate(key)`, then call the memoised function again; see `#cache-memo`',
      ],
      fallbackCacheShape: [
        'This cache construction has a shape without an automatic rewrite',
        'Write `memo(factory, { key, ttl, capacity })` by hand; see `#cache-memo`',
      ],
      autoBatch: [
        'A batched request resolver becomes a batch loader',
        'Use `batch(loader, { maxBatch, window })` with one result for each key in key order; see `#cache-memo`',
      ],
      autoBatchCall: [
        '`Effect.request` is a call of the batched function',
        'Call `load(key)`; see `#cache-memo`',
      ],
      fallbackResolver: [
        'This request resolver has a shape without an automatic rewrite',
        'Write `batch(loader, { maxBatch, window })` by hand and return one result for each key in key order; see `#cache-memo`',
      ],
      fallbackRequestCall: [
        'The resolver of this request is not a batched function in this file',
        'Call `load(key)` on the function that `batch` returns; see `#cache-memo`',
      ],
    }),
  ),
]);
