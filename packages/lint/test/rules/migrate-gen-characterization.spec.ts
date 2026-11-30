/*
Feature: migrate-gen keeps its current output on edge shapes (T-1251 characterization)
  As the maintainer refactoring migrate-gen for complexity 10 and depth 3
  I want the shapes the main spec does not pin to keep today's reports and fixes
  So that the refactor is proven behaviour-preserving

  Scenario: inline op operands contribute only the members of their own type literal (valid)
    Given `yield* op<{ errors: E; deps: D; ... }>()(...)`, `yield* op<Spec>()(...)` or `yield* op()(...)`
    When the rule runs with --fix
    Then the outer spec lists `errors` and `deps` of a type literal and nothing for the other shapes

  Scenario: Effect leaves are inlined and unknown leaves fall back (invalid and exceptional)
    Given `yield*` of `Effect.sync`, `Effect.sleep`, `Effect.succeed`, `Effect.fail`, `Effect.never`, `Clock.currentTimeMillis`, a call of a call, a computed member or an unknown duration
    When the rule runs with --fix
    Then known leaves are inlined with parentheses where needed, and the unknown shapes report `fallbackYield` with no fix

  Scenario: service variables, memo locals and cache constructions type their reads (valid)
    Given a service variable, a memo local read through `Cache.get` or a call, and names bound to `Cache.make` / `Cache.makeWith` or to other calls
    When the rule runs with --fix
    Then reads are typed from the service or the memo, and only `Cache.make` / `Cache.makeWith` bound to a name are memo reads

  Scenario: a failure in a compound assignment falls back (exceptional)
    Given `n -= yield* Effect.fail(new Boom())`
    When the rule runs
    Then it reports `fallbackYield` there and changes nothing

  Scenario: generator call shapes are classified (valid and exceptional)
    Given `Effect.fn` with and without a span string, an empty span, two span arguments, another callee, a return type, a non-generator, an async generator, a bound generator, extra arguments and a sequence callee
    When the rule runs with --fix
    Then rewritable shapes become ops named from the binding, typed or extra-argument shapes report `fallbackGenShape`, async and bound generators report `fallbackYield`, the rest stay

  Scenario: sync-proven generators become plain functions with every leaf shape (invalid)
    Given generators referenced only by `Effect.runSync` or by each other whose leaves are failures, sync thunks of every body shape, values and calls of each other
    When the rule runs with --fix
    Then each becomes a plain function and every leaf is rewritten in place

  Scenario: generators with an unknown leaf or a non-runner reference stay ops (exceptional)
    Given generators whose leaf is an unknown call, a fail of a plain value, a succeed with two arguments, a yield inside an array, or that are referenced outside `Effect.runSync`
    When the rule runs with --fix
    Then they become ops or report `fallbackYield`, never plain functions

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Cache, Clock, Duration, Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen][T-1251] an inline op operand contributes the errors and deps members of its type literal',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  return yield* op<{ errors: Boom; deps: { db: Db }; note: string; run(): void }>()(async () => 1);',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op<{ errors: Boom; deps: { db: Db } }>('outer')(async ({ use }) => {",
        '  return await use(op<{ errors: Boom; deps: { db: Db }; note: string; run(): void }>()(async () => 1));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] an inline op operand without a type literal contributes nothing',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  const a = yield* op<Spec>()(async () => 1);',
        '  return yield* op()(async () => 2);',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        '  const a = await use(op<Spec>()(async () => 1));',
        '  return await use(op()(async () => 2));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] a call of a call that is not op falls back',
    code: withHeader(
      lines('const outer = Effect.gen(function* () {', '  return yield* make()(1);', '});'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] sync, sleep, succeed and fail operands are inlined',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  const a = yield* Effect.sync(read);',
        '  const b = yield* Effect.sync(obj.read);',
        '  const c = yield* Effect.sync(() => 1);',
        '  yield* Effect.sleep(Duration.seconds(2));',
        '  yield* Effect.succeed({ a: 1 });',
        '  const d = yield* Effect.succeed((a, b));',
        '  return yield* Effect.fail(new errors.Boom());',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op<{ errors: errors.Boom }>('outer')(async ({ fail, sleep }) => {",
        '  const a = read();',
        '  const b = obj.read();',
        '  const c = (() => 1)();',
        '  await sleep(2_000);',
        '  ({ a: 1 });',
        '  const d = (a, b);',
        '  return fail(new errors.Boom());',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] a fail of a value that is not constructed falls back',
    code: withHeader(
      lines('const outer = Effect.gen(function* () {', '  return yield* Effect.fail(err);', '});'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] a fail of a computed class falls back',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  return yield* Effect.fail(new (pick())());',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] a sleep of an unknown duration falls back',
    code: withHeader(
      lines('const outer = Effect.gen(function* () {', '  yield* Effect.sleep(d);', '});'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 3)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] Effect members that are not called are used as ops',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  yield* Effect.never;',
        '  const t = yield* Clock.currentTimeMillis;',
        '  return yield* Effect.void;',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op('outer')(async ({ use, now }) => {",
        '  await use(Effect.never);',
        '  const t = now();',
        '  return await use(Effect.void);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] reads of a service variable are typed from the service',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  const svc = yield* Svc;',
        '  const a = yield* svc.get(1);',
        '  const b = yield* svc.prop;',
        '  const c = yield* other.get();',
        '  return yield* (yield* Svc).run;',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op<{ errors: ErrorOf<ReturnType<Svc['get']>> | ErrorOf<Svc['prop']> | ErrorOf<ReturnType<typeof other.get>> | ErrorOf<Svc['run']>; deps: { svc: Svc } & Deps<ReturnType<typeof other.get>> }>('outer')(async ({ use, deps }) => {",
        '  const svc = deps.svc;',
        '  const a = await use(svc.get(1));',
        '  const b = await use(svc.prop);',
        '  const c = await use(other.get());',
        '  return await use(deps.svc.run);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] a computed read of a service variable falls back',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  const svc = yield* Svc;',
        '  return yield* svc[k];',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 4, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] a computed operand falls back',
    code: withHeader(
      lines('const outer = Effect.gen(function* () {', '  return yield* table[k];', '});'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] a call of a computed member falls back',
    code: withHeader(
      lines('const outer = Effect.gen(function* () {', '  return yield* table[k]();', '});'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 3, 10)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] Cache.get of a non-identifier cache is an ordinary operand',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        "  return yield* Cache.get(caches.a, 'k');",
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 15)],
    output: withHeader(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        "  return await use(Cache.get(caches.a, 'k'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] Cache.get of a memo local is typed from the memo, of another name it is an ordinary operand',
    code: withHeader(
      lines(
        'const makeItemCache = Cache.make({ lookup: (id: string) => Effect.succeed(id) });',
        'const outer = Effect.gen(function* () {',
        '  const cache = yield* makeItemCache;',
        "  const a = yield* Cache.get(cache, 'a');",
        "  const b = yield* Cache.get(other, 'b');",
        "  return yield* cache('c');",
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 3, 15)],
    output: withHeader(
      lines(
        'const makeItemCache = Cache.make({ lookup: (id: string) => Effect.succeed(id) });',
        "const outer = op<{ errors: ErrorOf<ReturnType<typeof makeItemCache>>; deps: Deps<ReturnType<typeof makeItemCache>> }>('outer')(async ({ use }) => {",
        '  const cache = makeItemCache;',
        "  const a = await use(Cache.get(cache, 'a'));",
        "  const b = await use(Cache.get(other, 'b'));",
        "  return await use(cache('c'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] only Cache.make and Cache.makeWith bound to a name are cache constructions',
    code: withHeader(
      lines(
        'const a = Cache.make({ capacity: 1 });',
        'const b = Cache.makeWith(f);',
        "const g = Cache.get(a, 'k');",
        'const h = make();',
        'const { i } = Cache.make({ capacity: 1 });',
        "const j = Cache['make']({});",
        'const outer = Effect.gen(function* () {',
        '  const x = yield* a;',
        '  const y = yield* b;',
        '  const z = yield* g;',
        '  const w = yield* h;',
        '  return yield* j;',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 8, 15)],
    output: withHeader(
      lines(
        'const a = Cache.make({ capacity: 1 });',
        'const b = Cache.makeWith(f);',
        "const g = Cache.get(a, 'k');",
        'const h = make();',
        'const { i } = Cache.make({ capacity: 1 });',
        "const j = Cache['make']({});",
        "const outer = op<{ errors: ErrorOf<typeof g> | ErrorOf<typeof h> | ErrorOf<typeof j>; deps: Deps<typeof g> & Deps<typeof h> & Deps<typeof j> }>('outer')(async ({ use }) => {",
        '  const x = a;',
        '  const y = b;',
        '  const z = await use(g);',
        '  const w = await use(h);',
        '  return await use(j);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] a failure in a compound assignment falls back',
    code: withHeader(
      lines(
        'const outer = Effect.gen(function* () {',
        '  let n = 0;',
        '  n += yield* a;',
        '  n = yield* b;',
        '  n -= yield* Effect.fail(new Boom());',
        '});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackYield', 6, 8)],
    output: null,
  },
  {
    name: '[migrate-gen][T-1251] generator call shapes',
    code: withHeader(
      lines(
        'const a = Effect.fn(function* (k: string) { return k; });',
        "const b = Effect.fn('')(function* () { return 1; });",
        "const c = Effect.fn('x', o)(function* () { return 1; });",
        "const d = other('x')(function* () { return 1; });",
        'const e = Effect.gen(function* (): Generator<never, number> { return 1; });',
        'const f = Effect.fn(notAGenerator);',
        'const g = Effect.gen(async function* () { return 1; });',
        'const h = Effect.gen(function* () { return 1; }.bind(this));',
        'const i = Effect.gen(function* () { return 1; }, extra);',
        'const j = (0, Effect.gen)(function* () { return 1; });',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('autoGen', 2, 11),
      reportAt('autoGen', 3, 11),
      reportAt('autoGen', 4, 11),
      reportAt('fallbackGenShape', 6, 11),
      reportAt('fallbackYield', 8, 11),
      reportAt('fallbackYield', 9, 11),
      reportAt('fallbackGenShape', 10, 11),
    ],
    output: withHeader(
      lines(
        "const a = (k: string) => op('a')(async () => { return k; });",
        "const b = () => op('b')(async () => { return 1; });",
        "const c = () => op('c')(async () => { return 1; });",
        "const d = other('x')(function* () { return 1; });",
        'const e = Effect.gen(function* (): Generator<never, number> { return 1; });',
        'const f = Effect.fn(notAGenerator);',
        'const g = Effect.gen(async function* () { return 1; });',
        'const h = Effect.gen(function* () { return 1; }.bind(this));',
        'const i = Effect.gen(function* () { return 1; }, extra);',
        'const j = (0, Effect.gen)(function* () { return 1; });',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-gen][T-1251] sync-proven generators become plain functions with every leaf shape',
    code: withHeader(
      lines(
        'const f = Effect.fn(function* (k: string) {',
        '  if (!k) return yield* Effect.fail(new Missing());',
        "  if (k === 'x') yield* new Missing();",
        "  if (k === 'y') yield* Effect.fail(new Missing());",
        '  const v = yield* Effect.sync(() => ({ a: 1 }));',
        '  const w = yield* Effect.sync(read);',
        '  const u = yield* Effect.sync(obj.read);',
        '  const z = yield* Effect.sync(() => { return 1; });',
        '  const q = yield* Effect.sync(() => (1, 2));',
        '  const s = yield* Effect.succeed((a, b));',
        '  const t = yield* Effect.succeed(k);',
        '  return yield* g(k);',
        '});',
        'const g = Effect.fn(function* (k: string) { return yield* Effect.succeed(k); });',
        'const h = Effect.fn(function* () { return 1; });',
        "export const out = Effect.runSync(f('a'));",
        'export const two = Effect.runSync(h());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('autoSyncFunction', 2, 11),
      reportAt('autoSyncFunction', 15, 11),
      reportAt('autoSyncFunction', 16, 11),
    ],
    output: withHeader(
      lines(
        'const f = (k: string) => {',
        '  if (!k) throw new Missing();',
        "  if (k === 'x') throw new Missing();",
        "  if (k === 'y') throw new Missing();",
        '  const v = ({ a: 1 });',
        '  const w = read();',
        '  const u = obj.read();',
        '  const z = (() => { return 1; })();',
        '  const q = (1, 2);',
        '  const s = (a, b);',
        '  const t = k;',
        '  return g(k);',
        '};',
        'const g = (k: string) => { return k; };',
        'const h = () => { return 1; };',
        "export const out = Effect.runSync(f('a'));",
        'export const two = Effect.runSync(h());',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] generators with an unknown leaf or a non-runner reference stay ops',
    code: withHeader(
      lines(
        'const g = Effect.fn(function* () { return yield* Effect.fail(err); });',
        'const h = Effect.fn(function* () { return yield* other(); });',
        'const i = Effect.fn(function* () { return yield* Effect.succeed(1, 2); });',
        'const j = Effect.fn(function* () { return [yield* Effect.succeed(1)]; });',
        'const k = Effect.fn(function* () { return 1; });',
        'export const b = Effect.runSync(g());',
        'export const c = Effect.runSync(h());',
        'export const d = Effect.runSync(i());',
        'export const e = Effect.runSync(j());',
        'export const x = k;',
        'export const y = Effect.runPromise(k());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('fallbackYield', 2, 43),
      reportAt('autoGen', 3, 11),
      reportAt('autoGen', 4, 11),
      reportAt('autoGen', 5, 11),
      reportAt('autoGen', 6, 11),
    ],
    output: withHeader(
      lines(
        'const g = Effect.fn(function* () { return yield* Effect.fail(err); });',
        "const h = () => op<{ errors: ErrorOf<ReturnType<typeof other>>; deps: Deps<ReturnType<typeof other>> }>('h')(async ({ use }) => { return await use(other()); });",
        "const i = () => op('i')(async ({ use }) => { return await use(Effect.succeed(1, 2)); });",
        "const j = () => op('j')(async () => { return [1]; });",
        "const k = () => op('k')(async () => { return 1; });",
        'export const b = Effect.runSync(g());',
        'export const c = Effect.runSync(h());',
        'export const d = Effect.runSync(i());',
        'export const e = Effect.runSync(j());',
        'export const x = k;',
        'export const y = Effect.runPromise(k());',
      ),
    ),
    followUp: true,
  },
];

runRuleCases('migrate-gen', migrateGenRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
