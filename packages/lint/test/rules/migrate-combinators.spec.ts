import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-combinators] flip directly inside a runner belongs to migrate-run',
    code: withHeader('Effect.runPromise(Effect.flip(write));'),
  },
  {
    name: '[migrate-combinators] the callback-return position is owned by the parent rule',
    code: withHeader("Effect.catchTag(x, 'A', () => Effect.succeed(1));"),
  },
  {
    name: '[migrate-combinators] inside a generator the combinator is left to migrate-gen',
    code: withHeader('Effect.gen(function* () { const a = yield* Effect.succeed(1); return a; });'),
  },
  {
    name: '[migrate-combinators] already migrated',
    code: withHeader('map(load, f);'),
  },
  {
    name: '[migrate-combinators] a local object named Effect',
    code: lines('const Effect = { map: (a: number) => a };', 'Effect.map(1);'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-combinators] data-first map',
    code: withHeader('Effect.map(load, (r) => r.x);'),
    errors: [reportAt('autoCombinator', 2, 1)],
    output: withHeader('map(load, (r) => r.x);'),
  },
  {
    name: '[migrate-combinators] data-first tap',
    code: withHeader('Effect.tap(load, (r) => log(r));'),
    errors: [report('autoCombinator')],
    output: withHeader('tap(load, (r) => log(r));'),
  },
  {
    name: '[migrate-combinators] as and asVoid become map with a constant thunk',
    code: withHeader(lines('Effect.as(emit(e), res);', 'Effect.asVoid(write);')),
    errors: [report('autoCombinator'), report('autoCombinator')],
    output: withHeader(lines('map(emit(e), () => res);', 'map(write, () => undefined);')),
  },
  {
    name: '[migrate-combinators] as with an object literal value is parenthesised',
    code: withHeader('Effect.as(x, { ok: true });'),
    errors: [report('autoCombinator')],
    output: withHeader('map(x, () => ({ ok: true }));'),
  },
  {
    name: '[migrate-combinators] provideService uses a lowerCamel key',
    code: withHeader('Effect.provideService(query, LifecycleTable, table);'),
    errors: [report('autoCombinator')],
    output: withHeader('provide(query, { lifecycleTable: table });'),
  },
  {
    name: '[migrate-combinators] succeed and sync as standalone ops',
    code: withHeader(
      lines('const z = Effect.succeed(0);', 'const t = Effect.sync(() => Date.now());'),
    ),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines("const z = op('z')(async () => 0);", "const t = op('t')(async () => Date.now());"),
    ),
  },
  {
    name: '[migrate-combinators] Effect.sync around console.log stays a plain top-level log call',
    code: withHeader('const emit = (line: string) => Effect.sync(() => console.log(line));'),
    errors: [report('autoOp')],
    output: withHeader("const emit = (line: string) => op('emit')(async () => console.log(line));"),
  },
  {
    name: '[migrate-combinators] ignore and orDie',
    code: withHeader(lines('Effect.ignore(rm);', 'Effect.orDie(x);')),
    errors: [report('autoCombinator'), report('autoCombinator')],
    output: withHeader(lines('orElse(rm, () => undefined);', 'orElse(x, (e) => { throw e; });')),
  },
  {
    name: '[migrate-combinators] andThen with a function that returns a plain value',
    code: withHeader('Effect.andThen(a, (x) => x + 1);'),
    errors: [report('autoCombinator')],
    output: withHeader('map(a, (x) => x + 1);'),
  },
  {
    name: '[migrate-combinators] andThen and flatMap with a function that returns an effect',
    code: withHeader(
      lines(
        'const t1 = Effect.andThen(a, (x) => b(x));',
        'const t2 = Effect.flatMap(a, (x) => b(x));',
      ),
    ),
    errors: [report('autoBody'), report('autoBody')],
    output: withHeader(
      lines(
        "const t1 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>('t1')(async ({ use }) => {",
        '  const x = await use(a);',
        '  return await use(b(x));',
        '});',
        "const t2 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>('t2')(async ({ use }) => {",
        '  const x = await use(a);',
        '  return await use(b(x));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] [T-885] flatMap whose function picks between two effects becomes an op body, not a map returning ops',
    code: withHeader(
      'const t = Effect.flatMap(a, (item) => item === undefined ? gone(id) : found(item));',
    ),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        "const t = op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>('t')(async ({ use }) => {",
        '  const item = await use(a);',
        '  return await use(item === undefined ? gone(id) : found(item));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] [T-885] flatMap whose function picks between two plain values stays a map',
    code: withHeader('const t = Effect.flatMap(a, (item) => item === undefined ? 0 : item.n);'),
    errors: [report('autoCombinator')],
    output: withHeader('const t = map(a, (item) => item === undefined ? 0 : item.n);'),
  },
  {
    name: '[migrate-combinators] andThen with an effect value, not a function',
    code: withHeader('const t = Effect.andThen(a, next);'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        "const t = op<{ errors: ErrorOf<typeof a> | ErrorOf<typeof next>; deps: Deps<typeof a> & Deps<typeof next> }>('t')(async ({ use }) => {",
        '  await use(a);',
        '  return await use(next);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] andThen whose second operand is a failure',
    code: withHeader('const t = Effect.andThen(stripe.remove(id), Effect.fail(new Seed()));'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        "const t = op<{ errors: ErrorOf<ReturnType<typeof stripe.remove>> | Seed }>('t')(async ({ use, fail }) => {",
        '  await use(stripe.remove(id));',
        '  return fail(new Seed());',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] filterOrFail with function literals',
    code: withHeader(
      'const checked = Effect.filterOrFail(get, (s) => !s.startsWith(P), () => new Unseeded());',
    ),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        "const checked = op<{ errors: ErrorOf<typeof get> | Unseeded; deps: Deps<typeof get> }>('checked')(async ({ use, fail }) => {",
        '  const s = await use(get);',
        '  if (!(!s.startsWith(P))) return fail(new Unseeded());',
        '  return s;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] filterOrFail with function references',
    code: withHeader('const checked = Effect.filterOrFail(get, isValid, reject);'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        "const checked = op<{ errors: ErrorOf<typeof get> | ReturnType<typeof reject>; deps: Deps<typeof get> }>('checked')(async ({ use, fail }) => {",
        '  const v = await use(get);',
        '  if (!isValid(v)) return fail(reject(v));',
        '  return v;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] standalone fail becomes a failing op',
    code: withHeader('const gone = Effect.fail(new Gone());'),
    errors: [report('autoOp')],
    output: withHeader(
      "const gone = op<{ errors: Gone }>('gone')(async ({ fail }) => fail(new Gone()));",
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with a string literal declares string',
    code: withHeader(lines("const bad = Effect.fail('nope');")),
    errors: [report('autoOp')],
    output: withHeader(
      lines("const bad = op<{ errors: string }>('bad')(async ({ fail }) => fail('nope'));"),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with number literals declares number',
    code: withHeader(lines('const a = Effect.fail(42);', 'const b = Effect.fail(-1);')),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        "const a = op<{ errors: number }>('a')(async ({ fail }) => fail(42));",
        "const b = op<{ errors: number }>('b')(async ({ fail }) => fail(-1));",
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with template and boolean literals',
    code: withHeader(lines('const a = Effect.fail(`bad ${id}`);', 'const b = Effect.fail(true);')),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        "const a = op<{ errors: string }>('a')(async ({ fail }) => fail(`bad ${id}`));",
        "const b = op<{ errors: boolean }>('b')(async ({ fail }) => fail(true));",
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with an identifier reads typeof',
    code: withHeader(lines('const bad = Effect.fail(err);')),
    errors: [report('autoOp')],
    output: withHeader(
      lines("const bad = op<{ errors: typeof err }>('bad')(async ({ fail }) => fail(err));"),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with a call or object keeps no spec and no typeof over a call',
    code: withHeader(
      lines('const a = Effect.fail(makeError(id));', 'const b = Effect.fail({ code: 1 });'),
    ),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ fail }) => fail(makeError(id)));",
        "const b = op('b')(async ({ fail }) => fail({ code: 1 }));",
      ),
    ),
  },
  {
    name: '[migrate-combinators] die becomes a defect op that keeps the original error',
    code: withHeader("const broken = Effect.die(new Error('EACCES'));"),
    errors: [report('autoOp')],
    output: withHeader("const broken = op('broken')(async () => { throw new Error('EACCES'); });"),
  },
  {
    name: '[migrate-combinators] an op that is a property value is named by its key',
    code: withHeader('const api = { load: Effect.succeed(1) };'),
    errors: [report('autoOp')],
    output: withHeader("const api = { load: op('load')(async () => 1) };"),
  },
  {
    name: '[migrate-combinators] an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('run(Effect.succeed(1));'),
    errors: [report('autoOp')],
    output: withHeader("run(op('sample_L2')(async () => 1));"),
  },
  {
    name: '[migrate-combinators] a body that mentions its own binding name gets a suffixed name',
    code: withHeader('const t = Effect.sync(() => t.read());'),
    errors: [report('autoOp')],
    output: withHeader("const t = op('tOp')(async () => t.read());"),
  },
  {
    name: '[migrate-combinators] a body that uses this stays an arrow and is named',
    code: withHeader('const t = Effect.sync(() => this.value);'),
    errors: [report('autoOp')],
    output: withHeader("const t = op('t')(async () => this.value);"),
  },
  {
    name: '[migrate-combinators] standalone flip uses the generated helper',
    code: withHeader('const failures = Effect.flip(write);'),
    errors: [report('autoFlip')],
    output: withHeader(
      lines("import { flip } from './migrated/flip.ts';", 'const failures = flip(write);'),
    ),
  },
];

runRuleCases(
  'migrate-combinators',
  migrateCombinatorsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
