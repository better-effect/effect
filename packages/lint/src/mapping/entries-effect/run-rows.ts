import type { EffectRow } from '../seed.ts';

export const RUN_ROWS: readonly EffectRow[] = Object.freeze([
  Object.freeze({
    member: 'runPromise',
    type: false,
    core: true,
    replacement: '`await run(op, deps)` with a check on the outcome kind',
    line: 2669,
  }),
  Object.freeze({
    member: 'runPromiseWith',
    type: false,
    core: true,
    replacement: '`await run(op, deps)` with a check on the outcome kind',
    line: 2670,
  }),
  Object.freeze({
    member: 'runPromiseExit',
    type: false,
    core: true,
    replacement: '`const result = await run(op, deps, { signal })`',
    line: 2671,
  }),
  Object.freeze({
    member: 'runPromiseExitWith',
    type: false,
    core: true,
    replacement: '`const result = await run(op, deps, { signal })`',
    line: 2672,
  }),
  Object.freeze({
    member: 'runSync',
    type: false,
    core: false,
    replacement:
      '`await run(op, deps)`; for a synchronous value call a plain function instead of an op',
    line: 2673,
  }),
  Object.freeze({
    member: 'runSyncWith',
    type: false,
    core: false,
    replacement:
      '`await run(op, deps)`; for a synchronous value call a plain function instead of an op',
    line: 2674,
  }),
  Object.freeze({
    member: 'runSyncExit',
    type: false,
    core: false,
    replacement:
      '`await run(op, deps)`; for a synchronous value call a plain function instead of an op',
    line: 2675,
  }),
  Object.freeze({
    member: 'runSyncExitWith',
    type: false,
    core: false,
    replacement:
      '`await run(op, deps)`; for a synchronous value call a plain function instead of an op',
    line: 2676,
  }),
  Object.freeze({
    member: 'fn',
    type: false,
    core: false,
    replacement: '`ReturnType<typeof loadUser>`',
    line: 2677,
  }),
  Object.freeze({
    member: 'fnUntraced',
    type: false,
    core: true,
    replacement:
      "`const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => { … })`; add `traced('loadUser', …)` for a span",
    line: 2678,
  }),
  Object.freeze({
    member: 'clockWith',
    type: false,
    core: true,
    replacement: '`async ({ now, sleep }) => { … }`',
    line: 2680,
  }),
  Object.freeze({
    member: 'logWithLevel',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2681,
  }),
  Object.freeze({
    member: 'log',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2682,
  }),
  Object.freeze({
    member: 'logFatal',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2683,
  }),
  Object.freeze({
    member: 'logWarning',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2684,
  }),
  Object.freeze({
    member: 'logError',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2685,
  }),
  Object.freeze({
    member: 'logInfo',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2686,
  }),
  Object.freeze({
    member: 'logDebug',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2687,
  }),
  Object.freeze({
    member: 'logTrace',
    type: false,
    core: false,
    replacement:
      "`deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`",
    line: 2688,
  }),
  Object.freeze({
    member: 'withLogger',
    type: false,
    core: true,
    replacement: '`provide(sub, { log: testLog })`',
    line: 2689,
  }),
  Object.freeze({
    member: 'withSupervisor',
    type: false,
    core: false,
    replacement: 'nothing to write: no fibers to supervise; observe work with spans (`traced`)',
    line: 2690,
  }),
  Object.freeze({
    member: 'annotateLogs',
    type: false,
    core: false,
    replacement: '`const log = deps.log.child({ requestId }); provide(sub, { log })`',
    line: 2691,
  }),
  Object.freeze({
    member: 'annotateLogsScoped',
    type: false,
    core: false,
    replacement: '`const log = deps.log.child({ requestId }); provide(sub, { log })`',
    line: 2692,
  }),
  Object.freeze({
    member: 'withLogSpan',
    type: false,
    core: false,
    replacement: "`traced('step', sub)` from `@better-effect/otel`",
    line: 2693,
  }),
  Object.freeze({
    member: 'track',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')`",
    line: 2694,
  }),
  Object.freeze({
    member: 'trackSuccesses',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')`",
    line: 2695,
  }),
  Object.freeze({
    member: 'trackErrors',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')`",
    line: 2696,
  }),
  Object.freeze({
    member: 'trackDefects',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')`",
    line: 2697,
  }),
  Object.freeze({
    member: 'trackDuration',
    type: false,
    core: false,
    replacement:
      '`const t0 = now(); try { return await use(sub) } finally { histogram.record(now() - t0) }`',
    line: 2698,
  }),
  Object.freeze({
    member: 'TransactionRetryReason',
    type: true,
    core: false,
    replacement: 'nothing to write: no transaction journal exists',
    line: 2699,
  }),
  Object.freeze({
    member: 'TransactionMeta',
    type: true,
    core: false,
    replacement: 'nothing to write: no transaction journal exists',
    line: 2700,
  }),
  Object.freeze({
    member: 'TransactionMetaInner',
    type: true,
    core: false,
    replacement: 'nothing to write: no transaction journal exists',
    line: 2701,
  }),
  Object.freeze({
    member: 'Transaction',
    type: false,
    core: false,
    replacement: 'nothing to write: no transaction journal exists',
    line: 2702,
  }),
  Object.freeze({
    member: 'tx',
    type: false,
    core: false,
    replacement:
      'synchronous block: `balance.a -= n; balance.b += n` (atomic between `await`s); across awaits: `{ using _lock = await mutex.acquire({ signal }); await use(transfer) }` with `const mutex = semaphore(1)` from `@better-effect/sync`',
    line: 2703,
  }),
  Object.freeze({
    member: 'txRetry',
    type: false,
    core: false,
    replacement:
      '`while (!ready()) await use(changed.wait)` with a `deferred` or `channel` from `@better-effect/sync`',
    line: 2704,
  }),
  Object.freeze({
    member: 'Effectify',
    type: false,
    core: false,
    replacement: '`ReturnType<typeof promisify<…>>`',
    line: 2705,
  }),
  Object.freeze({
    member: 'effectify',
    type: false,
    core: false,
    replacement:
      '`const readFileOp = (p: string) => airlock({ classify: (cause) => new FsError({ cause }) })(() => promisify(fs.readFile)(p))`',
    line: 2706,
  }),
  Object.freeze({
    member: 'satisfiesSuccessType',
    type: false,
    core: false,
    replacement: '`sub satisfies Op<User, NotFound, { db: Db }>`',
    line: 2707,
  }),
  Object.freeze({
    member: 'satisfiesErrorType',
    type: false,
    core: false,
    replacement: '`sub satisfies Op<User, NotFound, { db: Db }>`',
    line: 2708,
  }),
  Object.freeze({
    member: 'satisfiesServicesType',
    type: false,
    core: false,
    replacement: '`sub satisfies Op<User, NotFound, { db: Db }>`',
    line: 2709,
  }),
  Object.freeze({
    member: 'mapEager',
    type: false,
    core: false,
    replacement: '`map(sub, f)`',
    line: 2710,
  }),
  Object.freeze({
    member: 'mapErrorEager',
    type: false,
    core: false,
    replacement: '`mapError(sub, (e) => new Wrapped({ cause: e }))`',
    line: 2711,
  }),
  Object.freeze({
    member: 'mapBothEager',
    type: false,
    core: false,
    replacement: '`map(mapError(sub, onError), onValue)`',
    line: 2712,
  }),
  Object.freeze({
    member: 'flatMapEager',
    type: false,
    core: false,
    replacement: '`const a = await use(first); const b = await use(next(a))`',
    line: 2713,
  }),
  Object.freeze({
    member: 'catchEager',
    type: false,
    core: false,
    replacement: '`orElse(sub, (error) => fallback(error))`',
    line: 2714,
  }),
  Object.freeze({
    member: 'fnUntracedEager',
    type: false,
    core: false,
    replacement:
      "`const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => { … })`; add `traced('loadUser', …)` for a span",
    line: 2715,
  }),
]);
