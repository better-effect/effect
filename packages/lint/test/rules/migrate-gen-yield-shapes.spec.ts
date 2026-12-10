import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportWithSuggestions } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Clock, Duration, Effect } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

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
  { valid: [], invalid: yieldShapeCases },
  { hosts: ['eslint', 'oxlint'] },
);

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
