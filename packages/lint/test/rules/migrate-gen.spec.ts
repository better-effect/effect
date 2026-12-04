import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { describe, expect, it } from '@rstest/core';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Clock, Duration, Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-gen] a plain generator that is not an Effect.gen argument',
    code: withHeader(lines('function* ids() { yield 1; }', 'for (const i of ids()) use(i);')),
  },
  {
    name: '[migrate-gen] SP-15 an already named op is left alone',
    code: withHeader("const nap = op('nap')(async () => { return 1; });"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] a leaf-only body',
    code: withHeader('const one = Effect.gen(function* () { return 1; });'),
    errors: [reportAt('autoGen', 2, 13)],
    output: withHeader("const one = op('one')(async () => { return 1; });"),
  },
  {
    name: '[migrate-gen] Effect.fn with a name becomes a function returning an op named with that string',
    code: withHeader(
      lines(
        "const verify = Effect.fn('verify')(function* (input: In) {",
        '  const t = yield* Clock.currentTimeMillis;',
        "  if (!ok(input, t)) return yield* new Rejected({ reason: 'x' });",
        '  return t;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const verify = (input: In) => op<{ errors: Rejected }>('verify')(async ({ fail, now }) => {",
        '  const t = now();',
        "  if (!ok(input, t)) return fail(new Rejected({ reason: 'x' }));",
        '  return t;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] Effect.fn without parameters',
    code: withHeader("const boot = Effect.fn('boot')(function* () { return 1; });"),
    errors: [report('autoGen')],
    output: withHeader("const boot = () => op('boot')(async () => { return 1; });"),
  },
  {
    name: '[migrate-gen] a span name that is not an identifier is kept as written',
    code: withHeader(
      lines(
        "const a = Effect.fn('cli.verify')(function* (n: number) { return n; });",
        "const b = Effect.fn('fan-out')(function* (n: number) { return n; });",
      ),
    ),
    errors: [report('autoGen'), report('autoGen')],
    output: withHeader(
      lines(
        "const a = (n: number) => op('cli.verify')(async () => { return n; });",
        "const b = (n: number) => op('fan-out')(async () => { return n; });",
      ),
    ),
  },
  {
    name: '[migrate-gen] Effect.fnUntraced with an anonymous generator is named from its binding',
    code: withHeader('const double = Effect.fnUntraced(function* (n: number) { return n * 2; });'),
    errors: [report('autoGen')],
    output: withHeader(
      "const double = (n: number) => op('double')(async () => { return n * 2; });",
    ),
  },
  {
    name: '[migrate-gen] Effect.fnUntraced with a named generator keeps the name',
    code: withHeader(
      'const triple = Effect.fnUntraced(function* triple(n: number) { return n * 3; });',
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "const triple = (n: number) => op('triple')(async () => { return n * 3; });",
    ),
  },
  {
    name: '[migrate-gen] sub-effects become await use(sub) with the spec from type queries',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const s = yield* verify(x);',
        '  const p = yield* load;',
        '  return s + p;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof verify>> | ErrorOf<typeof load>; deps: Deps<ReturnType<typeof verify>> & Deps<typeof load> }>('sample_L2')(async ({ use }) => {",
        '  const s = await use(verify(x));',
        '  const p = await use(load);',
        '  return s + p;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] service yields become deps entries with lowerCamel keys',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const cfg = yield* RouterConfig;',
        '  return cfg.port;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ deps: { routerConfig: RouterConfig } }>('sample_L2')(async ({ deps }) => {",
        '  const cfg = deps.routerConfig;',
        '  return cfg.port;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a leading acronym in the service name is fully lower-cased',
    filename: 'src/sample.ts',
    code: withHeader(
      lines('Effect.gen(function* () {', '  const c = yield* SQSClient;', '  return c;', '});'),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ deps: { sqsClient: SQSClient } }>('sample_L2')(async ({ deps }) => {",
        '  const c = deps.sqsClient;',
        '  return c;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a member effect of a service',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const secret = yield* (yield* SigningSecret).get;',
        '  return secret;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<SigningSecret['get']>; deps: { signingSecret: SigningSecret } }>('sample_L2')(async ({ use, deps }) => {",
        '  const secret = await use(deps.signingSecret.get);',
        '  return secret;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] leaf rewrites inside the body',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const a = yield* Effect.succeed(x);',
        '  const b = yield* Effect.sync(f);',
        '  yield* Effect.sleep(Duration.millis(250));',
        '  if (a) return yield* Effect.fail(new Gone());',
        '  return b;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: Gone }>('sample_L2')(async ({ fail, sleep }) => {",
        '  const a = x;',
        '  const b = f();',
        '  await sleep(250);',
        '  if (a) return fail(new Gone());',
        '  return b;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] the Effect type in a return annotation becomes Op',
    code: withHeader('function send(r: Req): Effect.Effect<Out, never, Dep> { return impl(r); }'),
    errors: [report('autoEffectType')],
    output: withHeader('function send(r: Req): Op<Out, never, Dep> { return impl(r); }'),
  },
  {
    name: '[migrate-gen] the helper types Success, Error and Services map to ValueOf, ErrorOf and Deps',
    code: withHeader(
      lines(
        'type A = Effect.Success<typeof job>;',
        'type E = Effect.Error<typeof job>;',
        'type R = Effect.Services<typeof job>;',
      ),
    ),
    errors: [report('autoEffectType'), report('autoEffectType'), report('autoEffectType')],
    output: withHeader(
      lines(
        'type A = ValueOf<typeof job>;',
        'type E = ErrorOf<typeof job>;',
        'type R = Deps<typeof job>;',
      ),
    ),
  },
  {
    name: '[migrate-gen] the context lists only used members in the fixed order',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const t = yield* Clock.currentTimeMillis;',
        '  if (t < 0) return yield* new Neg();',
        '  return t;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: Neg }>('sample_L2')(async ({ fail, now }) => {",
        '  const t = now();',
        '  if (t < 0) return fail(new Neg());',
        '  return t;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] yield inside loops and labels is a straight rewrite',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  outer: for (const t of ts) {',
        '    const r = yield* send(t);',
        '    if (r.done) break outer;',
        '  }',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof send>>; deps: Deps<ReturnType<typeof send>> }>('sample_L2')(async ({ use }) => {",
        '  outer: for (const t of ts) {',
        '    const r = await use(send(t));',
        '    if (r.done) break outer;',
        '  }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] try and finally around a yield',
    filename: 'src/sample.ts',
    code: withHeader(
      lines('Effect.gen(function* () {', '  try { yield* a; } finally { cleanup(); }', '});'),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>('sample_L2')(async ({ use }) => {",
        '  try { await use(a); } finally { cleanup(); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] parameter destructuring of Effect.fn is kept',
    code: withHeader("const f = Effect.fn('f')(function* ({ id, n = 1 }: In) { return id + n; });"),
    errors: [report('autoGen')],
    output: withHeader("const f = ({ id, n = 1 }: In) => op('f')(async () => { return id + n; });"),
  },
  {
    name: '[migrate-gen] a router-style body with closures and a retryable fake error',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const delivery = yield* Delivery;',
        '  let last = NOT_ATTEMPTED;',
        '  last = yield* delivery.send(req);',
        '  if (isRetryable(last)) return yield* new RetryableOutcome({ outcome: last });',
        '  return last;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: RetryableOutcome | ErrorOf<ReturnType<Delivery['send']>>; deps: { delivery: Delivery } }>('sample_L2')(async ({ use, fail, deps }) => {",
        '  const delivery = deps.delivery;',
        '  let last = NOT_ATTEMPTED;',
        '  last = await use(delivery.send(req));',
        '  if (isRetryable(last)) return fail(new RetryableOutcome({ outcome: last }));',
        '  return last;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a generator run only by runSync becomes a plain function that throws the tagged error',
    code: withHeader(
      lines(
        "const requireTestModeKey = Effect.fn('requireTestModeKey')(function* (k: string) {",
        "  if (!k.startsWith('sk_test_')) return yield* new KeyRejected();",
        '  return k;',
        '});',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
    errors: [report('autoSyncFunction')],
    output: withHeader(
      lines(
        'const requireTestModeKey = (k: string) => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
  },
  {
    name: '[migrate-gen] sync leaves and calls of other sync-proven functions are plain expressions',
    code: withHeader(
      lines(
        "const parseKey = Effect.fn('parseKey')(function* (k: string) { return k.trim(); });",
        "const readKey = Effect.fn('readKey')(function* (k: string) {",
        '  const a = yield* parseKey(k);',
        '  const b = yield* Effect.sync(() => lookup(a));',
        '  const c = yield* Effect.succeed(b);',
        '  return c;',
        '});',
        'const v = Effect.runSync(readKey(k));',
      ),
    ),
    errors: [report('autoSyncFunction'), report('autoSyncFunction')],
    output: withHeader(
      lines(
        'const parseKey = (k: string) => { return k.trim(); };',
        'const readKey = (k: string) => {',
        '  const a = parseKey(k);',
        '  const b = lookup(a);',
        '  const c = b;',
        '  return c;',
        '};',
        'const v = Effect.runSync(readKey(k));',
      ),
    ),
  },
  {
    name: '[migrate-gen] a generator also run asynchronously stays an op',
    code: withHeader(
      lines(
        "const f = Effect.fn('f')(function* (n: number) { return n; });",
        'const a = Effect.runSync(f(1));',
        'const b = await Effect.runPromise(f(2));',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const f = (n: number) => op('f')(async () => { return n; });",
        'const a = Effect.runSync(f(1));',
        'const b = await Effect.runPromise(f(2));',
      ),
    ),
  },
  {
    name: '[migrate-gen] a runSync generator that yields a service stays an op',
    code: withHeader(
      lines(
        "const g = Effect.fn('g')(function* () {",
        '  const cfg = yield* RouterConfig;',
        '  return cfg.port;',
        '});',
        'const p = Effect.runSync(g());',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const g = () => op<{ deps: { routerConfig: RouterConfig } }>('g')(async ({ deps }) => {",
        '  const cfg = deps.routerConfig;',
        '  return cfg.port;',
        '});',
        'const p = Effect.runSync(g());',
      ),
    ),
  },
  {
    name: '[migrate-gen] a sync generator that no runSync refers to stays an op',
    code: withHeader(
      lines(
        "const h = Effect.fn('h')(function* (n: number) { return n + 1; });",
        'export const out = h(1);',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const h = (n: number) => op('h')(async () => { return n + 1; });",
        'export const out = h(1);',
      ),
    ),
  },
  {
    name: '[migrate-gen] Effect.fn with pipeable extra arguments',
    code: withHeader(
      "const x = Effect.fn('x')(function* () { return 1; }, Effect.catchTag('A', h));",
    ),
    errors: [reportAt('fallbackGenShape', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-gen] this inside the generator',
    code: withHeader(
      'class S { run() { return Effect.gen(function* () { return this.v; }.bind(this)); } }',
    ),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] yield without a star and yield in an unsupported position',
    code: withHeader('Effect.gen(function* () { const v = yield x; return foo(yield* a); });'),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] yield star inside a nested arrow function stays and is reported',
    code: withHeader(
      'Effect.gen(function* () { items.forEach((i) => { void (function* () { yield* step(i); })(); }); });',
    ),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] async generator function',
    code: withHeader('Effect.gen(async function* () { return 1; });'),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] an options object as first argument',
    code: withHeader('Effect.gen({ self: this }, function* () { return 1; });'),
    errors: [report('fallbackGenShape')],
    output: null,
  },
  {
    name: '[migrate-gen] a pending inner generator is converted first (pass 1)',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.gen(function* () { const a = yield* Effect.gen(function* () { return 1; }); });',
    ),
    errors: [report('pendingInner'), report('autoGen')],
    output: withHeader(
      "Effect.gen(function* () { const a = yield* op('sample_L2')(async () => { return 1; }); });",
    ),
    followUp: true,
  },
  {
    name: '[migrate-gen] a pending inner generator is converted first (pass 2)',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.gen(function* () { const a = yield* op('sample_L2')(async () => { return 1; }); });",
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "op('sample_L2Op')(async ({ use }) => { const a = await use(op('sample_L2')(async () => { return 1; })); });",
    ),
  },
  {
    name: '[migrate-gen] a local named now keeps its name and the context member is aliased',
    code: withHeader(
      lines(
        'const stamp = (label: string) => Effect.gen(function* () {',
        '  const now: number = yield* Clock.currentTimeMillis;',
        '  return `${label}@${now}`;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 34)],
    output: withHeader(
      lines(
        "const stamp = (label: string) => op('stamp')(async ({ now: ctxNow }) => {",
        '  const now: number = ctxNow();',
        '  return `${label}@${now}`;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] every context member whose name is taken by a body-level local is aliased',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const use = yield* load(id);',
        '  const t = yield* Clock.currentTimeMillis;',
        '  return [use, t];',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> }>('sample_L2')(async ({ use: ctxUse, now }) => {",
        '  const use = await ctxUse(load(id));',
        '  const t = now();',
        '  return [use, t];',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a nested function parameter named now does not trigger an alias',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const t = yield* Clock.currentTimeMillis;',
        '  return [1].map((now) => now + t);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op('sample_L2')(async ({ now }) => {",
        '  const t = now();',
        '  return [1].map((now) => now + t);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a service local with a member call types its spec from the service class only',
    code: withHeader(
      lines(
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 30)],
    output: withHeader(
      lines(
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] [T-888] an imported service whose last value use disappears becomes a type-only import',
    code: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 3, 30)],
    output: withHeader(
      lines(
        "import type { Store } from './store.ts';",
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] [T-888] an imported service still read as a value elsewhere keeps its value import',
    code: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'export const tag = Store;',
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 4, 30)],
    output: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'export const tag = Store;',
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] an operand that is a call on an effect namespace adds no type query',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const name = yield* loadOrDefault(id);',
        '  yield* Effect.logInfo(`loaded ${name}`);',
        '  return name;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof loadOrDefault>>; deps: Deps<ReturnType<typeof loadOrDefault>> }>('sample_L2')(async ({ use }) => {",
        '  const name = await use(loadOrDefault(id));',
        '  await use(Effect.logInfo(`loaded ${name}`));',
        '  return name;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a Cache.get operand adds no type query and the other operands keep theirs',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const cache = yield* makeItemCache;',
        "  const first = yield* Cache.get(cache, 'a');",
        '  return first.name;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeItemCache>; deps: Deps<typeof makeItemCache> }>('sample_L2')(async ({ use }) => {",
        '  const cache = await use(makeItemCache);',
        "  const first = await use(Cache.get(cache, 'a'));",
        '  return first.name;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] SP-15 an op that is a property value is named by its key',
    filename: 'src/sample.ts',
    code: withHeader('const api = { run: Effect.gen(function* () { return 1; }) };'),
    errors: [report('autoGen')],
    output: withHeader("const api = { run: op('run')(async () => { return 1; }) };"),
  },
  {
    name: "[migrate-gen] SP-15 an op returned by a named arrow takes the arrow's name",
    filename: 'src/sample.ts',
    code: withHeader('const boot = () => Effect.gen(function* () { return 1; });'),
    errors: [report('autoGen')],
    output: withHeader("const boot = () => op('boot')(async () => { return 1; });"),
  },
  {
    name: '[migrate-gen] SP-15 an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('Effect.retry(Effect.gen(function* () { return 1; }), policy);'),
    errors: [report('autoGen')],
    output: withHeader("Effect.retry(op('sample_L2')(async () => { return 1; }), policy);"),
  },
  {
    name: '[migrate-gen] SP-15 a binding the body mentions gets the suffix Op',
    filename: 'src/sample.ts',
    code: withHeader('const loop = Effect.gen(function* () { return loop; });'),
    errors: [report('autoGen')],
    output: withHeader("const loop = op('loopOp')(async () => { return loop; });"),
  },
];

runRuleCases('migrate-gen', migrateGenRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

// T-1261: memo reads. The same-file case declares the construction; the cross-file cases import it and get
// the local name through the `memoExports` option (filled per reading file by the CLI importer scan).
const memoProgram = (local: string): string =>
  lines(
    'const program = Effect.gen(function* () {',
    `  const cache = yield* ${local};`,
    "  return yield* cache('a');",
    '});',
  );
const memoOutput = (local: string): string =>
  lines(
    `const program = op<{ errors: ErrorOf<ReturnType<typeof ${local}>>; deps: Deps<ReturnType<typeof ${local}>> }>('program')(async ({ use }) => {`,
    `  const cache = ${local};`,
    "  return await use(cache('a'));",
    '});',
  );
const SAME_FILE_MEMO = lines(
  "import { Cache, Effect } from 'effect';",
  'const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });',
);
const RENAMED_IMPORT = "import { makeItemCache as itemCache } from './lookup.ts';";
const memoInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] T-1261 a same-file cache construction read with yield star becomes the plain name and types the later call from the memo',
    filename: 'src/sample.ts',
    code: lines(SAME_FILE_MEMO, memoProgram('makeItemCache')),
    errors: [report('autoGen')],
    output: lines(SAME_FILE_MEMO, memoOutput('makeItemCache')),
  },
  ...[
    { imported: "import { makeItemCache } from './lookup.ts';", local: 'makeItemCache' },
    { imported: RENAMED_IMPORT, local: 'itemCache' },
  ].map(({ imported, local }): InvalidCase => ({
    name: `[migrate-gen] T-1261 a listed cross-file memo read (${local}) becomes the plain name and types the later call from the memo`,
    filename: 'src/sample.ts',
    options: [{ memoExports: [local] }],
    code: withHeader(lines(imported, memoProgram(local))),
    errors: [report('autoGen')],
    output: withHeader(lines(imported, memoOutput(local))),
  })),
  ...[
    { label: 'no option', options: undefined },
    { label: 'an empty list', options: [{ memoExports: [] }] },
    { label: 'an unrelated list', options: [{ memoExports: ['otherCache'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-gen] T-1261 with ${label} an imported read stays an ordinary operand`,
    filename: 'src/sample.ts',
    ...(options === undefined ? {} : { options }),
    code: withHeader(lines(RENAMED_IMPORT, memoProgram('itemCache'))),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        RENAMED_IMPORT,
        "const program = op<{ errors: ErrorOf<typeof itemCache>; deps: Deps<typeof itemCache> }>('program')(async ({ use }) => {",
        '  const cache = await use(itemCache);',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  })),
];

// T-1275: `yield* Cache.get(<memo local>, key)` is the Effect-era spelling of `yield* cache(key)` (migrate-cache
// rewrites it afterwards), so the spec is typed from the memo too. A get on an unbound local keeps T-872.
const cacheGetProgram = (local: string): string =>
  lines(
    'const program = Effect.gen(function* () {',
    `  const cache = yield* ${local};`,
    "  const first = yield* Cache.get(cache, 'a');",
    "  const second = yield* Cache.get(cache, 'a');",
    '  return first + second;',
    '});',
  );
const cacheGetOutput = (local: string): string =>
  lines(
    `const program = op<{ errors: ErrorOf<ReturnType<typeof ${local}>>; deps: Deps<ReturnType<typeof ${local}>> }>('program')(async ({ use }) => {`,
    `  const cache = ${local};`,
    "  const first = await use(Cache.get(cache, 'a'));",
    "  const second = await use(Cache.get(cache, 'a'));",
    '  return first + second;',
    '});',
  );
const CACHE_HEADER = "import { Cache, Effect } from 'effect';";
const cacheGetInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] T-1275 a Cache.get on a same-file memo local is typed from the memo',
    filename: 'src/sample.ts',
    code: lines(SAME_FILE_MEMO, cacheGetProgram('makeItemCache')),
    errors: [report('autoGen')],
    output: lines(SAME_FILE_MEMO, cacheGetOutput('makeItemCache')),
  },
  ...[
    { imported: "import { makeItemCache } from './lookup.ts';", local: 'makeItemCache' },
    { imported: RENAMED_IMPORT, local: 'itemCache' },
  ].map(({ imported, local }): InvalidCase => ({
    name: `[migrate-gen] T-1275 a Cache.get on a listed cross-file memo local (${local}) is typed from the memo`,
    filename: 'src/sample.ts',
    options: [{ memoExports: [local] }],
    code: lines(CACHE_HEADER, imported, cacheGetProgram(local)),
    errors: [report('autoGen')],
    output: lines(CACHE_HEADER, imported, cacheGetOutput(local)),
  })),
  {
    name: '[migrate-gen] T-1275 a Cache.get on a local that no memo read bound adds no spec ref',
    filename: 'src/sample.ts',
    options: [{ memoExports: ['makeItemCache'] }],
    code: lines(
      CACHE_HEADER,
      'const program = (store: Store) => Effect.gen(function* () {',
      "  const first = yield* Cache.get(store, 'a');",
      '  return first;',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      CACHE_HEADER,
      "const program = (store: Store) => op('program')(async ({ use }) => {",
      "  const first = await use(Cache.get(store, 'a'));",
      '  return first;',
      '});',
    ),
  },
];

const yieldShapeCases: InvalidCase[] = [
  {
    name: '[migrate-gen] T-1313 a nested service read as a call argument',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        "const pick = Effect.fn('pick')(function* (config: Config) {",
        '  const selection = selectTargets(yield* (yield* Discovery).activeItems, config);',
        '  return selection;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const pick = (config: Config) => op<{ errors: ErrorOf<Discovery['activeItems']>; deps: { discovery: Discovery } }>('pick')(async ({ use, deps }) => {",
        '  const selection = selectTargets(await use(deps.discovery.activeItems), config);',
        '  return selection;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] T-1313 a service tag read as a member object or as an argument',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const port = (yield* RouterConfig).port;',
        '  emit(yield* RouterLog, port);',
        '  return port;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ deps: { routerConfig: RouterConfig; routerLog: RouterLog } }>('sample_L2')(async ({ deps }) => {",
        '  const port = (deps.routerConfig).port;',
        '  emit(deps.routerLog, port);',
        '  return port;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] T-1313 the clock read as an operand of an operator or inside an object member',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        "const run = Effect.fn('run')(function* (input: In, startedAt: number) {",
        '  const remaining = input.deadlineMs - (yield* Clock.currentTimeMillis);',
        '  const result = { ms: (yield* Clock.currentTimeMillis) - startedAt, remaining };',
        '  return result;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const run = (input: In, startedAt: number) => op('run')(async ({ now }) => {",
        '  const remaining = input.deadlineMs - (now());',
        '  const result = { ms: (now()) - startedAt, remaining };',
        '  return result;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] T-1313 an op read as the object of a member access keeps its parentheses',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const stripe = yield* StripeEndpoints;',
        '  const managed = (yield* stripe.list).filter((e) => e.managed);',
        '  return managed;',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<StripeEndpoints['list']>; deps: { stripeEndpoints: StripeEndpoints } }>('sample_L2')(async ({ use, deps }) => {",
        '  const stripe = deps.stripeEndpoints;',
        '  const managed = (await use(stripe.list)).filter((e) => e.managed);',
        '  return managed;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] T-1313 a router-style body with every shape leaves no generator',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        "const attempt = Effect.fn('attempt')(function* (event: AlbEvent, input: In) {",
        '  const config = yield* RouterConfig;',
        '  const delivery = yield* Delivery;',
        '  if (!event.body) return yield* new MissingBody();',
        '  const secret = yield* (yield* SigningSecret).get;',
        '  const rows = select(yield* (yield* Discovery).activeItems, config);',
        '  const left = input.deadlineMs - (yield* Clock.currentTimeMillis);',
        '  const out = yield* delivery.send(rows[0]);',
        '  if (left < 0) return yield* new RetryableOutcome({ outcome: out });',
        '  return { secret, ms: (yield* Clock.currentTimeMillis) - left };',
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const attempt = (event: AlbEvent, input: In) => op<{ errors: MissingBody | RetryableOutcome | ErrorOf<SigningSecret['get']> | ErrorOf<Discovery['activeItems']> | ErrorOf<ReturnType<Delivery['send']>>; deps: { routerConfig: RouterConfig; delivery: Delivery; signingSecret: SigningSecret; discovery: Discovery } }>('attempt')(async ({ use, fail, deps, now }) => {",
        '  const config = deps.routerConfig;',
        '  const delivery = deps.delivery;',
        '  if (!event.body) return fail(new MissingBody());',
        '  const secret = await use(deps.signingSecret.get);',
        '  const rows = select(await use(deps.discovery.activeItems), config);',
        '  const left = input.deadlineMs - (now());',
        '  const out = await use(delivery.send(rows[0]));',
        '  if (left < 0) return fail(new RetryableOutcome({ outcome: out }));',
        '  return { secret, ms: (now()) - left };',
        '});',
      ),
    ),
  },
  ...[
    'Effect.gen(function* () { const a = foo(yield* new Gone()); return a; });',
    'Effect.gen(function* () { const a = ok ? 1 : yield* new Gone(); return a; });',
    'Effect.gen(function* () { return foo(yield* Effect.fail(new Gone())); });',
    'Effect.gen(function* () { return yield* foo(yield* new Gone()); });',
    'Effect.gen(function* () { return yield* (yield* a); });',
  ].map((code): InvalidCase => ({
    name: `[migrate-gen] T-1313 a yield that cannot be written in place keeps the fallback: ${code}`,
    code: withHeader(code),
    errors: [report('fallbackYield')],
    output: null,
  })),
  {
    name: '[migrate-gen] T-1330 a clock read inside an object member of a yielded call',
    code: withHeader(
      lines(
        "const fanOut = Effect.fn('fanOut')(function* (startedAt: number) {",
        '  const log = yield* RouterLog;',
        "  yield* log.emit({ event: 'done', ms: (yield* Clock.currentTimeMillis) - startedAt });",
        '});',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const fanOut = (startedAt: number) => op<{ errors: ErrorOf<ReturnType<RouterLog['emit']>>; deps: { routerLog: RouterLog } }>('fanOut')(async ({ use, deps, now }) => {",
        '  const log = deps.routerLog;',
        "  await use(log.emit({ event: 'done', ms: (now()) - startedAt }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] T-1330 a nested read inside a nested read, three levels deep',
    filename: 'src/sample.ts',
    code: withHeader('Effect.gen(function* () { return yield* a(yield* b(yield* c)); });'),
    errors: [report('autoGen')],
    output: withHeader(
      "op<{ errors: ErrorOf<typeof c> | ErrorOf<ReturnType<typeof b>> | ErrorOf<ReturnType<typeof a>>; deps: Deps<typeof c> & Deps<ReturnType<typeof b>> & Deps<ReturnType<typeof a>> }>('sample_L2')(async ({ use }) => { return await use(a(await use(b(await use(c))))); });",
    ),
  },
  {
    name: '[migrate-gen] T-1330 a service read inside the argument of a yielded call',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.gen(function* () { return yield* send(yield* (yield* Discovery).activeItems); });',
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "op<{ errors: ErrorOf<Discovery['activeItems']> | ErrorOf<ReturnType<typeof send>>; deps: { discovery: Discovery } & Deps<ReturnType<typeof send>> }>('sample_L2')(async ({ use, deps }) => { return await use(send(await use(deps.discovery.activeItems))); });",
    ),
  },
  {
    name: '[migrate-gen] T-1330 a clock read inside the value of a yielded Effect.succeed',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.gen(function* () { const t = yield* Effect.succeed((yield* Clock.currentTimeMillis) + 1); return t; });',
    ),
    errors: [report('autoGen')],
    output: withHeader("op('sample_L2')(async ({ now }) => { const t = (now()) + 1; return t; });"),
  },
  {
    name: '[migrate-gen] T-1313 a generator run by runSync with a yield inside a call becomes an op, not a plain function',
    code: withHeader(
      lines(
        "const f = Effect.fn('f')(function* () { return foo(yield* Effect.succeed(1)); });",
        'const v = Effect.runSync(f());',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const f = () => op('f')(async () => { return foo(1); });",
        'const v = Effect.runSync(f());',
      ),
    ),
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: [...memoInvalid, ...cacheGetInvalid, ...yieldShapeCases] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-gen options', () => {
  const NAME = 'migrate-gen';
  it('[T-1261] accepts no option, an empty object and a list of memo names', () => {
    expect(acceptsOptions(NAME, migrateGenRule, [])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{}])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: [] }])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: ['makeItemCache'] }])).toBe(true);
  });
  it('[T-1261] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: 'makeItemCache' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memos: [] }])).toBe(false);
  });
});

// Typed mode (ESLint with projectService only; oxlint has no type information, D-YE-01).
const typedInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] typed mode offers an inlined spec',
    code: lines(
      "import { Effect } from 'effect';",
      'class Rejected {}',
      'class DiscoveryFailed {}',
      'declare const x: number;',
      'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
      'Effect.gen(function* () { return yield* verify(x); });',
    ),
    errors: [
      {
        ...reportWithSuggestions('autoGen', [
          {
            messageId: 'inlineSpec',
            output: lines(
              "import { Effect } from 'effect';",
              'class Rejected {}',
              'class DiscoveryFailed {}',
              'declare const x: number;',
              'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
              "op<{ errors: Rejected | DiscoveryFailed }>('file_L6')(async ({ use }) => { return await use(verify(x)); });",
            ),
          },
        ]),
      },
    ],
    output: lines(
      "import { Effect } from 'effect';",
      'class Rejected {}',
      'class DiscoveryFailed {}',
      'declare const x: number;',
      'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
      "op<{ errors: ErrorOf<ReturnType<typeof verify>>; deps: Deps<ReturnType<typeof verify>> }>('file_L6')(async ({ use }) => { return await use(verify(x)); });",
    ),
    followUp: true,
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
