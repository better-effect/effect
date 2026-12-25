import type { EffectRow } from '../seed.ts';

export const CONTROL_ROWS: readonly EffectRow[] = Object.freeze([
  Object.freeze({
    member: 'tapDefect',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o`",
    line: 2554,
  }),
  Object.freeze({
    member: 'eventually',
    type: false,
    core: false,
    replacement: '`retry(sub, { times: 5 })` from `@better-effect/schedule`: bounded on purpose',
    line: 2555,
  }),
  Object.freeze({
    member: 'Retry',
    type: false,
    core: false,
    replacement:
      '`RetryOptions` type of `@better-effect/schedule` (`{ times, delay | policy, retryIf, retryOnError }`)',
    line: 2556,
  }),
  Object.freeze({
    member: 'retry',
    type: false,
    core: false,
    replacement:
      "`retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule`",
    line: 2557,
  }),
  Object.freeze({
    member: 'retryOrElse',
    type: false,
    core: false,
    replacement: '`orElse(retry(sub, { times: 3 }), (e) => fallback(e))`',
    line: 2558,
  }),
  Object.freeze({
    member: 'sandbox',
    type: false,
    core: true,
    replacement: '`const outcome = await use(settle(sub))`',
    line: 2559,
  }),
  Object.freeze({
    member: 'ignore',
    type: false,
    core: true,
    replacement: "`await use(orElse(sub, () => op('ignoreFailure')(async () => undefined)))`",
    line: 2560,
  }),
  Object.freeze({
    member: 'ignoreCause',
    type: false,
    core: true,
    replacement: '`await use(settle(sub))` and drop the outcome',
    line: 2561,
  }),
  Object.freeze({
    member: 'withExecutionPlan',
    type: false,
    core: false,
    replacement:
      '`fallback(makeOp, steps)` from `@better-effect/schedule` (sibling proposal N-C09-01); without it: `orElse(retry(provide(sub, a), p), () => retry(provide(sub, b), p))`',
    line: 2562,
  }),
  Object.freeze({
    member: 'withErrorReporting',
    type: false,
    core: false,
    replacement:
      '`span.recordException(error); span.setStatus({ code: SpanStatusCode.ERROR })` (OpenTelemetry API); `traced` in `@better-effect/otel` does it for named ops',
    line: 2563,
  }),
  Object.freeze({
    member: 'orElseSucceed',
    type: false,
    core: true,
    replacement: "`orElse(sub, () => op('useDefault')(async () => defaultValue))`",
    line: 2564,
  }),
  Object.freeze({
    member: 'firstSuccessOf',
    type: false,
    core: true,
    replacement:
      '`orElse(a, () => orElse(b, () => c))`; or a `for` loop over candidates keeping the last error',
    line: 2565,
  }),
  Object.freeze({
    member: 'timeout',
    type: false,
    core: true,
    replacement: '`timeout(sub, 5_000)`',
    line: 2566,
  }),
  Object.freeze({
    member: 'timeoutOption',
    type: false,
    core: true,
    replacement:
      "`timeout(sub, 5_000, { orElse: () => op('timeoutFallback')(async () => undefined) })`",
    line: 2567,
  }),
  Object.freeze({
    member: 'timeoutOrElse',
    type: false,
    core: true,
    replacement:
      "`timeout(sub, 5_000, { orElse: () => op('timeoutFallback')(async () => ({ status: 0, error: 'timeout' })) })`",
    line: 2568,
  }),
  Object.freeze({
    member: 'delay',
    type: false,
    core: true,
    replacement: '`await sleep(250); return use(sub)`',
    line: 2569,
  }),
  Object.freeze({
    member: 'sleep',
    type: false,
    core: true,
    replacement: '`await sleep(250)`',
    line: 2570,
  }),
  Object.freeze({
    member: 'timed',
    type: false,
    core: true,
    replacement: '`const t0 = now(); const a = await use(sub); const tookMs = now() - t0`',
    line: 2571,
  }),
  Object.freeze({
    member: 'raceAll',
    type: false,
    core: true,
    replacement: '`await use(race([a, b, c]))`',
    line: 2572,
  }),
  Object.freeze({
    member: 'raceAllFirst',
    type: false,
    core: true,
    replacement:
      "`const first = await use(race([a, b, c]))`: first to settle, like `Promise.race` (decided DL-59, closes the old question); Effect's `race` (first success) is `any`",
    line: 2573,
  }),
  Object.freeze({
    member: 'race',
    type: false,
    core: true,
    replacement: '`await use(race([a, b, c]))`',
    line: 2574,
  }),
  Object.freeze({
    member: 'raceFirst',
    type: false,
    core: true,
    replacement:
      "`const first = await use(race([a, b, c]))`: first to settle, like `Promise.race` (decided DL-59, closes the old question); Effect's `race` (first success) is `any`",
    line: 2575,
  }),
  Object.freeze({
    member: 'filter',
    type: false,
    core: true,
    replacement:
      '`const keep = await use(all(xs.map(check), { concurrency: 8 })); return xs.filter((_, i) => keep[i])`',
    line: 2576,
  }),
  Object.freeze({
    member: 'filterMap',
    type: false,
    core: true,
    replacement: '`(await use(all(xs.map(f)))).filter((y) => y !== undefined)`',
    line: 2577,
  }),
  Object.freeze({
    member: 'filterMapEffect',
    type: false,
    core: true,
    replacement: '`(await use(all(xs.map(f)))).filter((y) => y !== undefined)`',
    line: 2578,
  }),
  Object.freeze({
    member: 'filterOrElse',
    type: false,
    core: false,
    replacement: '`const a = await use(sub); return ok(a) ? a : use(other(a))`',
    line: 2579,
  }),
  Object.freeze({
    member: 'filterMapOrElse',
    type: false,
    core: false,
    replacement: '`const a = await use(sub); return ok(a) ? a : use(other(a))`',
    line: 2580,
  }),
  Object.freeze({
    member: 'filterOrFail',
    type: false,
    core: false,
    replacement: '`const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))`',
    line: 2581,
  }),
  Object.freeze({
    member: 'filterMapOrFail',
    type: false,
    core: false,
    replacement: '`const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))`',
    line: 2582,
  }),
  Object.freeze({
    member: 'when',
    type: false,
    core: false,
    replacement: '`if (cond) await use(sub)`',
    line: 2583,
  }),
  Object.freeze({
    member: 'match',
    type: false,
    core: true,
    replacement:
      "`orElse(map(sub, onSuccess), (e) => op('recoverMatch')(async () => onFailure(e)))`",
    line: 2584,
  }),
  Object.freeze({
    member: 'matchEager',
    type: false,
    core: false,
    replacement:
      "`orElse(map(sub, onSuccess), (e) => op('recoverMatch')(async () => onFailure(e)))`",
    line: 2585,
  }),
  Object.freeze({
    member: 'matchCause',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); switch (o.kind) { case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': … }`",
    line: 2586,
  }),
  Object.freeze({
    member: 'matchCauseEager',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); switch (o.kind) { case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': … }`",
    line: 2587,
  }),
  Object.freeze({
    member: 'matchCauseEffectEager',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); switch (o.kind) { case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': … }`",
    line: 2588,
  }),
  Object.freeze({
    member: 'matchCauseEffect',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); switch (o.kind) { case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': … }`",
    line: 2589,
  }),
  Object.freeze({
    member: 'matchEffect',
    type: false,
    core: true,
    replacement:
      "`const r = await use(asResult(sub)); if (r.kind === 'ok') return use(onSuccess(r.value)); if (r.kind === 'failure') return use(onFailure(r.error)); return panic(causeOf(r))`",
    line: 2590,
  }),
]);
