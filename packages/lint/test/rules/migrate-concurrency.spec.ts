import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Duration, Effect, Fiber } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-concurrency] already migrated',
    code: withHeader(
      lines('all(xs.map(f), { concurrency: 1 });', 'any([a, b]);', 'timeout(x, 1000);'),
    ),
  },
  {
    name: '[migrate-concurrency] Promise.all is not an effect call',
    code: withHeader('Promise.all(xs.map(f));'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] timeoutOrElse with a template duration in milliseconds',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: `${ms} millis`, orElse: () => Effect.succeed('timeout') });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, ms, { orElse: () => 'timeout' });"),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a template duration in seconds',
    code: withHeader(
      'Effect.timeoutOrElse(send, { duration: `${secs} seconds`, orElse: () => Effect.succeed(null) });',
    ),
    errors: [report('autoTimeout')],
    output: withHeader('timeout(send, secs * 1_000, { orElse: () => null });'),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse whose fallback is an already migrated op call',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: 5000, orElse: () => op()(async () => 'timeout') });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, 5000, { orElse: () => op()(async () => 'timeout') });"),
  },
  {
    name: '[migrate-concurrency] forEach with unbounded concurrency',
    code: withHeader("Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' });"),
    errors: [reportAt('autoAll', 2, 1)],
    output: withHeader("all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' });"),
  },
  {
    name: "[migrate-concurrency] forEach without options keeps Effect's sequential default",
    code: withHeader('Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] forEach with options lacking concurrency',
    code: withHeader('Effect.forEach(xs, f, { batching: true });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { batching: true, concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] forEach with a numeric concurrency and an index parameter',
    code: withHeader('Effect.forEach(xs, (x, i) => run(x, i), { concurrency: 4 });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map((x, i) => run(x, i)), { concurrency: 4 });'),
  },
  {
    name: '[migrate-concurrency] forEach with discard',
    code: withHeader('Effect.forEach(xs, f, { concurrency: 2, discard: true });'),
    errors: [report('autoAll')],
    output: withHeader('map(all(xs.map(f), { concurrency: 2 }), () => undefined);'),
  },
  {
    name: '[migrate-concurrency] all over a record or tuple keeps its first argument',
    code: withHeader('Effect.all({ a, b }, { concurrency: 2 });'),
    errors: [report('autoAll')],
    output: withHeader('all({ a, b }, { concurrency: 2 });'),
  },
  {
    name: '[migrate-concurrency] all without options gets the explicit sequential default',
    code: withHeader('Effect.all([a, b]);'),
    errors: [report('autoAll')],
    output: withHeader('all([a, b], { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] a syntactically non-array iterable is spread',
    code: withHeader('Effect.forEach(new Set(ids), f);'),
    errors: [report('autoAll')],
    output: withHeader('all([...new Set(ids)].map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] race and raceAll become any',
    code: withHeader(lines('Effect.raceAll([a, b]);', 'Effect.race(a, b);', 'Effect.raceAll(xs);')),
    errors: [report('autoAny'), report('autoAny'), report('autoAny')],
    output: withHeader(lines('any([a, b]);', 'any([a, b]);', 'any(xs);')),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a succeed fallback',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: Duration.millis(ms), orElse: () => Effect.succeed({ status: 0, error: 'timeout' }) });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, ms, { orElse: () => ({ status: 0, error: 'timeout' }) });"),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a simple string duration',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: '5 seconds', orElse: () => Effect.succeed(null) });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader('timeout(send, 5_000, { orElse: () => null });'),
  },
  {
    name: '[migrate-concurrency] timeout becomes timeout with milliseconds (the failure type gains TimeoutLimitError)',
    code: withHeader(
      lines("Effect.timeout(x, '5 seconds');", 'Effect.timeout(y, Duration.seconds(2));'),
    ),
    errors: [report('autoTimeout'), report('autoTimeout')],
    output: withHeader(lines('timeout(x, 5_000);', 'timeout(y, 2_000);')),
  },
  {
    name: '[migrate-concurrency] forkChild joined in the same body becomes a scope with an explicit exit',
    code: withHeader(
      lines(
        'const job = op()(async ({ use }) => {',
        '  const child = await use(Effect.forkChild(work));',
        '  const out = await use(Fiber.join(child));',
        '  return out;',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const job = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    const out = unwrap(await child.done);',
        '    return out;',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a join whose value is not used still rethrows, and a returned join stays a return',
    code: withHeader(
      lines(
        'const a = op()(async ({ use }) => {',
        '  const child = await use(Effect.fork(work));',
        '  await use(Fiber.join(child));',
        '});',
        'const b = op()(async ({ use }) => {',
        '  const child = await use(Effect.fork(work));',
        '  return await use(Fiber.join(child));',
        '});',
      ),
    ),
    errors: [report('autoScope'), report('autoScope')],
    output: withHeader(
      lines(
        'const a = op()(async ({ use }) => {',
        '  await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    unwrap(await child.done);',
        "  }, { onExit: 'abort' }));",
        '});',
        'const b = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    return unwrap(await child.done);',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a fork interrupted in the same body',
    code: withHeader(
      lines(
        'const watcher = op()(async ({ use }) => {',
        '  const f = await use(Effect.fork(poll));',
        '  await use(step);',
        '  await use(Fiber.interrupt(f));',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const watcher = op()(async ({ use }) => {',
        '  await use(scope(async (s) => {',
        '    const f = s.spawn(poll);',
        '    await use(step);',
        '    f.abort();',
        '    await f.done;',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a fork whose fiber is never used',
    code: withHeader(
      lines(
        'const server = op()(async ({ use }) => {',
        '  await use(Effect.forkChild(beat));',
        '  return await use(serve);',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const server = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    s.spawn(beat);',
        '    return await use(serve);',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] explicit options are copied in their order',
    code: withHeader('Effect.forEach(xs, f, { concurrency: 4, batching: true });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { concurrency: 4, batching: true });'),
  },
  {
    name: '[migrate-concurrency] an untyped host cannot see that the iterable is not an array',
    code: withHeader('Effect.forEach(set, f);'),
    errors: [report('autoAll')],
    output: withHeader('all(set.map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse whose fallback is not a succeed',
    code: withHeader('Effect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });'),
    errors: [report('fallbackTimeoutFallback')],
    output: null,
  },
  {
    name: '[migrate-concurrency] a fiber that is stored, returned or passed on',
    code: withHeader(
      lines(
        'const start = op()(async ({ use }) => {',
        '  return await use(Effect.fork(job));',
        '});',
        'const register = op()(async ({ use }) => {',
        '  const f = await use(Effect.forkChild(other));',
        '  registry.set(id, f);',
        '});',
      ),
    ),
    errors: [report('fallbackFiber'), report('fallbackFiber')],
    output: null,
  },
  {
    name: '[migrate-concurrency] inherited concurrency and a result-shape option',
    code: withHeader(
      lines(
        "Effect.forEach(xs, f, { concurrency: 'inherit' });",
        "Effect.all(xs, { mode: 'either' });",
      ),
    ),
    errors: [report('fallbackConcurrency'), report('fallbackConcurrency')],
    output: null,
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Typed mode (ESLint with projectService only; oxlint has no type information, D-YE-01): the checker says
// the iterable is not an array, so the fix spreads it.
const typedInvalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] typed hosts spread a non-array iterable',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(set, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'all([...set].map(f), { concurrency: 1 });',
    ),
  },
  {
    name: '[migrate-concurrency] typed hosts keep an array iterable as written',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const xs: string[];',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(xs, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      "import { Effect } from 'effect';",
      'declare const xs: string[];',
      'declare const f: (s: string) => Effect<void>;',
      'all(xs.map(f), { concurrency: 1 });',
    ),
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
