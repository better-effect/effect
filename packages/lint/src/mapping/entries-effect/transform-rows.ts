import type { EffectRow } from '../seed.ts';

export const TRANSFORM_ROWS: readonly EffectRow[] = Object.freeze([
  Object.freeze({
    member: 'fromResult',
    type: false,
    core: true,
    replacement: "`if (r.kind !== 'ok') return fail(r.error); const value = r.value`",
    line: 2514,
  }),
  Object.freeze({
    member: 'fromOption',
    type: false,
    core: false,
    replacement: '`if (x == null) return fail(new Missing())`',
    line: 2515,
  }),
  Object.freeze({
    member: 'transposeOption',
    type: false,
    core: false,
    replacement: '`const v = maybe === undefined ? undefined : await use(maybe)`',
    line: 2516,
  }),
  Object.freeze({
    member: 'fromNullishOr',
    type: false,
    core: false,
    replacement: '`if (x == null) return fail(new Missing())`',
    line: 2517,
  }),
  Object.freeze({
    member: 'flatMap',
    type: false,
    core: true,
    replacement: '`const a = await use(first); const b = await use(next(a))`',
    line: 2518,
  }),
  Object.freeze({
    member: 'flatten',
    type: false,
    core: true,
    replacement: '`await use(await use(outer))`',
    line: 2519,
  }),
  Object.freeze({
    member: 'andThen',
    type: false,
    core: true,
    replacement: '`const a = await use(first); const b = await use(next(a))`',
    line: 2520,
  }),
  Object.freeze({
    member: 'tap',
    type: false,
    core: true,
    replacement:
      '`tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))`',
    line: 2521,
  }),
  Object.freeze({
    member: 'result',
    type: false,
    core: false,
    replacement: 'Q-C08-02: `const r = await attempt(sub)` (proposed), or only `settle(sub)`?',
    line: 2522,
  }),
  Object.freeze({
    member: 'option',
    type: false,
    core: true,
    replacement: '`await use(recover(sub, { NotFound: () => undefined }))`',
    line: 2523,
  }),
  Object.freeze({
    member: 'exit',
    type: false,
    core: true,
    replacement:
      "`const outcome = await use(settle(sub))` → `kind: 'ok' | 'failure' | 'defect' | 'aborted'`",
    line: 2524,
  }),
  Object.freeze({
    member: 'map',
    type: false,
    core: true,
    replacement: '`map(sub, f)`; in a body: `f(await use(sub))`',
    line: 2525,
  }),
  Object.freeze({
    member: 'as',
    type: false,
    core: false,
    replacement: '`await use(sub); return value`',
    line: 2526,
  }),
  Object.freeze({
    member: 'asSome',
    type: false,
    core: false,
    replacement: '`return await use(sub)`',
    line: 2527,
  }),
  Object.freeze({
    member: 'asVoid',
    type: false,
    core: false,
    replacement: '`await use(sub); return`',
    line: 2528,
  }),
  Object.freeze({
    member: 'flip',
    type: false,
    core: false,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind === 'ok') return fail(new Unexpected({ value: o.value })); if (o.kind === 'failure') return o.error`",
    line: 2529,
  }),
  Object.freeze({
    member: 'zip',
    type: false,
    core: true,
    replacement:
      '`const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once)',
    line: 2530,
  }),
  Object.freeze({
    member: 'zipWith',
    type: false,
    core: true,
    replacement:
      '`const [a, b] = await use(all([x, y], { concurrency: 1 })); return f(a, b)` (migration writes `concurrency: 1`, DL-59)',
    line: 2531,
  }),
  Object.freeze({
    member: 'catch',
    type: false,
    core: true,
    replacement: '`orElse(sub, (error) => fallback(error))`',
    line: 2532,
  }),
  Object.freeze({
    member: 'catchTag',
    type: false,
    core: true,
    replacement: "`recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })`",
    line: 2533,
  }),
  Object.freeze({
    member: 'catchTags',
    type: false,
    core: true,
    replacement: "`recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })`",
    line: 2534,
  }),
  Object.freeze({
    member: 'catchReason',
    type: false,
    core: false,
    replacement:
      "`orElse(sub, (e) => e.name === 'AiError' && e.reason.name === 'RateLimit' ? retryLater() : op<{ errors: E }>('failAgain')(async ({ fail }) => fail(e)))`",
    line: 2535,
  }),
  Object.freeze({
    member: 'catchReasons',
    type: false,
    core: false,
    replacement:
      "`orElse(sub, (e) => e.name === 'AiError' && e.reason.name === 'RateLimit' ? retryLater() : op<{ errors: E }>('failAgain')(async ({ fail }) => fail(e)))`",
    line: 2536,
  }),
  Object.freeze({
    member: 'TagsWithReason',
    type: true,
    core: false,
    replacement: "`Extract<E, { reason: { name: string } }>['name']`",
    line: 2537,
  }),
  Object.freeze({
    member: 'unwrapReason',
    type: false,
    core: false,
    replacement:
      "`orElse(sub, (e) => e.name === 'AiError' && e.reason.name === 'RateLimit' ? retryLater() : op<{ errors: E }>('failAgain')(async ({ fail }) => fail(e)))`",
    line: 2538,
  }),
  Object.freeze({
    member: 'catchCause',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)`",
    line: 2539,
  }),
  Object.freeze({
    member: 'catchDefect',
    type: false,
    core: false,
    replacement: '`try { await use(sub) } catch (defect) { … }`',
    line: 2540,
  }),
  Object.freeze({
    member: 'catchIf',
    type: false,
    core: true,
    replacement:
      "`orElse(sub, (e) => (isTransient(e) ? fallback(e) : op<{ errors: E }>('failAgain')(async ({ fail }) => fail(e))))`",
    line: 2541,
  }),
  Object.freeze({
    member: 'catchFilter',
    type: false,
    core: true,
    replacement:
      "`orElse(sub, (e) => (isTransient(e) ? fallback(e) : op<{ errors: E }>('failAgain')(async ({ fail }) => fail(e))))`",
    line: 2542,
  }),
  Object.freeze({
    member: 'catchNoSuchElement',
    type: false,
    core: false,
    replacement: '`const x = await use(sub); if (x === undefined) …`',
    line: 2543,
  }),
  Object.freeze({
    member: 'catchCauseIf',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)`",
    line: 2544,
  }),
  Object.freeze({
    member: 'catchCauseFilter',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)`",
    line: 2545,
  }),
  Object.freeze({
    member: 'mapError',
    type: false,
    core: true,
    replacement: '`mapError(sub, (e) => new Wrapped({ cause: e }))`',
    line: 2546,
  }),
  Object.freeze({
    member: 'mapBoth',
    type: false,
    core: true,
    replacement: '`map(mapError(sub, onError), onValue)`',
    line: 2547,
  }),
  Object.freeze({
    member: 'orDie',
    type: false,
    core: true,
    replacement:
      "`orElse(sub, (e) => op('stopOnFailure')(async () => { throw new Error('unexpected', { cause: e }) }))`",
    line: 2548,
  }),
  Object.freeze({
    member: 'tapError',
    type: false,
    core: true,
    replacement: '`mapError(sub, (e) => { deps.log.warn(e.name); return e })`',
    line: 2549,
  }),
  Object.freeze({
    member: 'tapErrorTag',
    type: false,
    core: true,
    replacement: '`mapError(sub, (e) => { deps.log.warn(e.name); return e })`',
    line: 2550,
  }),
  Object.freeze({
    member: 'tapCause',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o`",
    line: 2551,
  }),
  Object.freeze({
    member: 'tapCauseIf',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o`",
    line: 2552,
  }),
  Object.freeze({
    member: 'tapCauseFilter',
    type: false,
    core: true,
    replacement:
      "`const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o`",
    line: 2553,
  }),
]);
