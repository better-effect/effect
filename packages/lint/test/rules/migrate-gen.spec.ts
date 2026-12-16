import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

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
];

runRuleCases('migrate-gen', migrateGenRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
