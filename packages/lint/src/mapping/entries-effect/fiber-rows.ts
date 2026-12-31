import type { EffectRow } from '../seed.ts';

export const FIBER_ROWS: readonly EffectRow[] = Object.freeze([
  Object.freeze({
    member: 'abortSignal',
    type: false,
    core: true,
    replacement: '`async ({ signal }) => fetch(url, { signal })`',
    line: 2629,
  }),
  Object.freeze({
    member: 'Repeat',
    type: false,
    core: false,
    replacement: '`RepeatOptions` type of `@better-effect/schedule`',
    line: 2630,
  }),
  Object.freeze({
    member: 'forever',
    type: false,
    core: false,
    replacement: '`while (!signal.aborted) { await use(sub) }`',
    line: 2631,
  }),
  Object.freeze({
    member: 'repeat',
    type: false,
    core: false,
    replacement: '`repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule`',
    line: 2632,
  }),
  Object.freeze({
    member: 'repeatOrElse',
    type: false,
    core: false,
    replacement: '`orElse(repeat(sub, { times: 10 }), (e) => fallback(e))`',
    line: 2633,
  }),
  Object.freeze({
    member: 'replicate',
    type: false,
    core: false,
    replacement: '`Array.from({ length: n }, () => sub)`',
    line: 2634,
  }),
  Object.freeze({
    member: 'replicateEffect',
    type: false,
    core: true,
    replacement: '`await use(all(Array.from({ length: n }, () => sub), { concurrency: 4 }))`',
    line: 2635,
  }),
  Object.freeze({
    member: 'schedule',
    type: false,
    core: false,
    replacement: '`repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule`',
    line: 2636,
  }),
  Object.freeze({
    member: 'scheduleFrom',
    type: false,
    core: false,
    replacement: '`repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule`',
    line: 2637,
  }),
  Object.freeze({
    member: 'tracer',
    type: false,
    core: false,
    replacement:
      "`trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests",
    line: 2638,
  }),
  Object.freeze({
    member: 'withTracer',
    type: false,
    core: false,
    replacement:
      "`trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests",
    line: 2639,
  }),
  Object.freeze({
    member: 'withTracerEnabled',
    type: false,
    core: false,
    replacement: 'a sampler in the OpenTelemetry SDK configuration',
    line: 2640,
  }),
  Object.freeze({
    member: 'withTracerTiming',
    type: false,
    core: false,
    replacement: 'nothing to write: OpenTelemetry spans always carry timing',
    line: 2641,
  }),
  Object.freeze({
    member: 'annotateSpans',
    type: false,
    core: false,
    replacement: '`trace.getActiveSpan()?.setAttributes({ userId })`',
    line: 2642,
  }),
  Object.freeze({
    member: 'annotateCurrentSpan',
    type: false,
    core: false,
    replacement: '`trace.getActiveSpan()?.setAttributes({ userId })`',
    line: 2643,
  }),
  Object.freeze({
    member: 'currentSpan',
    type: false,
    core: false,
    replacement: '`trace.getActiveSpan()`',
    line: 2644,
  }),
  Object.freeze({
    member: 'currentParentSpan',
    type: false,
    core: false,
    replacement: '`trace.getActiveSpan()`',
    line: 2645,
  }),
  Object.freeze({
    member: 'spanAnnotations',
    type: false,
    core: false,
    replacement:
      'pass them when creating the span: `tracer.startActiveSpan(name, { attributes, links }, fn)`',
    line: 2646,
  }),
  Object.freeze({
    member: 'spanLinks',
    type: false,
    core: false,
    replacement:
      'pass them when creating the span: `tracer.startActiveSpan(name, { attributes, links }, fn)`',
    line: 2647,
  }),
  Object.freeze({
    member: 'linkSpans',
    type: false,
    core: false,
    replacement:
      '`tracer.startActiveSpan(name, { links: [{ context: other.spanContext() }] }, fn)`',
    line: 2648,
  }),
  Object.freeze({
    member: 'makeSpan',
    type: false,
    core: false,
    replacement:
      '`tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })`',
    line: 2649,
  }),
  Object.freeze({
    member: 'makeSpanScoped',
    type: false,
    core: false,
    replacement:
      '`tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })`',
    line: 2650,
  }),
  Object.freeze({
    member: 'useSpan',
    type: false,
    core: false,
    replacement:
      '`tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })`',
    line: 2651,
  }),
  Object.freeze({
    member: 'withSpan',
    type: false,
    core: false,
    replacement: "`traced('charge', sub)` from `@better-effect/otel`",
    line: 2652,
  }),
  Object.freeze({
    member: 'withSpanScoped',
    type: false,
    core: false,
    replacement: "`traced('charge', sub)` from `@better-effect/otel`",
    line: 2653,
  }),
  Object.freeze({
    member: 'withParentSpan',
    type: false,
    core: false,
    replacement: '`context.with(trace.setSpan(context.active(), parent), () => run(op, deps))`',
    line: 2654,
  }),
  Object.freeze({
    member: 'request',
    type: false,
    core: false,
    replacement:
      '`const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache`',
    line: 2655,
  }),
  Object.freeze({
    member: 'requestUnsafe',
    type: false,
    core: false,
    replacement:
      '`const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache`',
    line: 2656,
  }),
  Object.freeze({
    member: 'forkChild',
    type: false,
    core: true,
    replacement: '`scope(async (s) => { const task = s.spawn(sub); … })`',
    line: 2657,
  }),
  Object.freeze({
    member: 'forkIn',
    type: false,
    core: true,
    replacement: 'pass the scope handle: `(s) => s.spawn(sub)`',
    line: 2658,
  }),
  Object.freeze({
    member: 'forkScoped',
    type: false,
    core: true,
    replacement: '`scope(async (s) => { const task = s.spawn(sub); … })`',
    line: 2659,
  }),
  Object.freeze({
    member: 'forkDetach',
    type: false,
    core: true,
    replacement:
      '`waitUntil(op)` on the op context hands the work to the app, which owns it and waits for it at shutdown (DL-102); where no op context exists, give `run` a `waitUntil` sink in its third argument (DL-142)',
    line: 2660,
  }),
  Object.freeze({
    member: 'awaitAllChildren',
    type: false,
    core: false,
    replacement: 'nothing to write: `scope` joins all children before it returns',
    line: 2661,
  }),
  Object.freeze({
    member: 'fiber',
    type: false,
    core: false,
    replacement:
      'nothing to write: there is no current fiber; the per-run handles are `signal` and the body context',
    line: 2662,
  }),
  Object.freeze({
    member: 'fiberId',
    type: false,
    core: false,
    replacement:
      'nothing to write: there is no current fiber; the per-run handles are `signal` and the body context',
    line: 2663,
  }),
  Object.freeze({
    member: 'RunOptions',
    type: true,
    core: true,
    replacement: '`{ signal, clock }` third argument of `run`',
    line: 2664,
  }),
  Object.freeze({
    member: 'runFork',
    type: false,
    core: true,
    replacement:
      '`const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })`',
    line: 2665,
  }),
  Object.freeze({
    member: 'runForkWith',
    type: false,
    core: true,
    replacement:
      '`const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })`',
    line: 2666,
  }),
  Object.freeze({
    member: 'runCallbackWith',
    type: false,
    core: true,
    replacement: '`run(op, deps).then((result) => onDone(result))`',
    line: 2667,
  }),
  Object.freeze({
    member: 'runCallback',
    type: false,
    core: true,
    replacement: '`run(op, deps).then((result) => onDone(result))`',
    line: 2668,
  }),
]);
