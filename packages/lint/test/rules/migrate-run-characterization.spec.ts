/*
Feature: migrate-run keeps its current output on edge shapes (T-1251 characterization)
  As the maintainer refactoring migrate-run for complexity 10 and depth 3
  I want the shapes the main spec does not pin to keep today's reports and fixes
  So that the refactor is proven behaviour-preserving

  Scenario: runner calls with argument shapes `run` cannot take keep the report without a fix (exceptional)
    Given `Effect.runPromise`, `Effect.runSync` or `Effect.runPromiseExit` with three arguments or a spread
    When the rule runs
    Then it reports `autoRun`, `fallbackRunSync` or `autoRunExit` and changes nothing

  Scenario: an operand that is still a generator waits for migrate-gen (exceptional)
    Given a runner, `run(Effect.provide(gen, deps), {})`, `run(gen, map)`, `provide(gen, map)` or a standalone `Effect.provide(gen, deps)`
    When the rule runs
    Then it reports the usual message id and changes nothing

  Scenario: exit values that are not a plain awaited const report the usage fallback with the run fix (invalid)
    Given a `runPromiseExit` that is not awaited, destructured, reassigned or read by an unknown member
    When the rule runs with --fix
    Then each unknown use reports `fallbackExitUsage`, the first one carries the fix, and known reads inside larger expressions are parenthesised

  Scenario: run and provide with factory maps keep their options and skip unknown shapes (valid and invalid)
    Given factory maps from literals, function return types, every-return bodies, spreads, methods or hinted calls, and run calls with options
    When the rule runs with --fix
    Then the map is built with `wire` and the options stay; non-empty deps objects, four arguments, unknown returns, missing returns, chains deeper than the limit, member calls, names declared twice and calls that are not `run` stay

  Scenario: a provide is owned by a runner only when the runner is a name or an Effect runner (valid and invalid)
    Given `Effect.provide` passed to `(0, f)(...)`, to `Effect.runFork(...)` or with a spread
    When the rule runs with --fix
    Then the first becomes `provide(op, deps)`, the second reports only the runner fallback, the spread stays

  Scenario: sync runners unwrap plain calls and fall back outside async functions (valid and invalid)
    Given `Effect.runSync` of a plain function call, inside a sync function, or with options inside an async function; and other callee shapes
    When the rule runs with --fix
    Then the plain call is unwrapped, the sync function reports `fallbackRunSync`, the async one keeps its options; `runSyncExit` and `runFork` report fallbacks

  Scenario: flipped failures in tests read the tag only from recognised assertions (valid and invalid)
    Given `Effect.flip` inside a runner in a test, destructured, assigned, in a for initialiser, with two arguments, or followed by assertions of many shapes
    When the rule runs with --fix
    Then a plain `toBeInstanceOf(Class)` or `_tag` literal assertion names the tag, other shapes leave a tagless read, two arguments fall back, and only tag keys of recognised expectations become `name`

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1251] run of a provided op with non-empty deps stays',
    code: withHeader(lines('const r = await run(Effect.provide(p, deps), { a: 1 });')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] run with a factory map and four arguments stays',
    code: withHeader(lines('const r = await run(p, { store: () => impl }, o, extra);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a function with one unknown return does not make a factory map',
    code: withHeader(
      lines(
        'const make = () => { if (x) return { a: () => 1 }; return base; };',
        'const r = await run(p, make());',
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a function without a return does not make a factory map',
    code: withHeader(lines('function make() { log(1); }', 'const r = await run(p, make());')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a chain of constants deeper than the limit is not followed',
    code: withHeader(
      lines(
        'const a = { s: () => 1 };',
        'const b = a;',
        'const c = b;',
        'const d = c;',
        'const e = d;',
        'const f = e;',
        'const r = await run(p, f);',
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a member call is not taken for a factory map',
    code: withHeader(lines('const r = await run(p, lib.make());')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a call that is not run stays',
    code: withHeader(lines('const r = await other(p, { store: () => impl });')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a name declared twice is not followed',
    code: withHeader(
      lines('var m = { s: () => 1 };', 'var m = { s: () => 2 };', 'const r = await run(p, m);'),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] provide with three arguments stays',
    code: withHeader(lines('const r = provide(p, { store: () => impl }, extra);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a provide of a spread stays',
    code: withHeader(lines('const r = Effect.provide(...xs);')),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1251] a runPromise with three arguments reports without a fix',
    code: withHeader(lines('const v = Effect.runPromise(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runSync with three arguments reports the sync fallback',
    code: withHeader(lines('const v = Effect.runSync(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromise of a spread reports without a fix',
    code: withHeader(lines('const v = Effect.runPromise(...args);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromiseExit with three arguments reports without a fix',
    code: withHeader(lines('const v = Effect.runPromiseExit(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromiseExit of a generator waits for migrate-gen',
    code: withHeader(
      lines('const exit = await Effect.runPromiseExit(Effect.gen(function* () { return 1; }));'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 20)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a provided generator inside run waits for migrate-gen',
    code: withHeader(
      lines(
        'const r = await run(Effect.provide(Effect.gen(function* () { return 1; }), deps), {});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 17)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a generator run with a factory map waits for migrate-gen',
    code: withHeader(
      lines('const r = await run(Effect.gen(function* () { return 1; }), { store: () => impl });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a generator provided with a factory map waits for migrate-gen',
    code: withHeader(
      lines('const r = provide(Effect.gen(function* () { return 1; }), { store: () => impl });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a standalone provide of a generator waits for migrate-gen',
    code: withHeader(
      lines('const r = Effect.provide(Effect.gen(function* () { return 1; }), deps);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] an exit run that is not awaited reports the usage fallback with the run fix',
    code: withHeader(lines('const pending = Effect.runPromiseExit(p);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackExitUsage', 2, 17)],
    output: withHeader(lines('const pending = run(p, {});')),
  },
  {
    name: '[migrate-run][T-1251] a destructured exit reports the usage fallback with the run fix',
    code: withHeader(lines('const { value } = await Effect.runPromiseExit(p);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackExitUsage', 2, 25)],
    output: withHeader(lines('const { value } = await run(p, {});')),
  },
  {
    name: '[migrate-run][T-1251] a reassigned exit and unknown exit reads report the usage fallback once with the fix',
    code: withHeader(
      lines(
        'let exit = await Effect.runPromiseExit(p);',
        'exit = other;',
        'if (Exit.isInterrupted(exit)) log(exit.cause);',
        'log(exit.value);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('fallbackExitUsage', 3, 1),
      reportAt('fallbackExitUsage', 4, 5),
      reportAt('fallbackExitUsage', 4, 35),
    ],
    output: withHeader(
      lines(
        'let exit = await run(p, {});',
        'exit = other;',
        'if (Exit.isInterrupted(exit)) log(exit.cause);',
        'log(exit.value);',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] exit reads inside larger expressions are parenthesised',
    code: withHeader(
      lines(
        'const exit = await Effect.runPromiseExit(p);',
        'const ok = !Exit.isSuccess(exit);',
        'const why = [Cause.squash(exit.cause)];',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 20)],
    output: withHeader(
      lines(
        'const exit = await run(p, {});',
        "const ok = !(exit.kind === 'ok');",
        "const why = [(exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error)];",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] run of a provided op keeps its options',
    code: withHeader(lines('const r = await run(Effect.provide(p, deps), {}, { signal });')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 17)],
    output: withHeader(lines('const r = await run(p, deps, { signal });')),
  },
  {
    name: '[migrate-run][T-1251] run with a factory map keeps its options',
    code: withHeader(lines('const r = await run(p, { store: () => impl }, { signal });')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps)))), {}, { signal });",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a function whose return type is a factory map makes a factory map',
    code: withHeader(
      lines(
        'function make(): { store: () => Store } { return build(); }',
        'const r = await run(p, make());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'function make(): { store: () => Store } { return build(); }',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<ReturnType<typeof make>> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(make(), { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a function whose every return is a factory map makes a factory map',
    code: withHeader(
      lines(
        'const make = () => { if (x) return { a: () => 1 }; return { b: () => 2 }; };',
        'const r = await run(p, make());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const make = () => { if (x) return { a: () => 1 }; return { b: () => 2 }; };',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<ReturnType<typeof make>> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(make(), { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] function expressions and spread literals are factories',
    code: withHeader(
      lines(
        'const r = await run(p, { store: function () { return impl; }, ...{ log: () => 1 } });',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire({ store: function () { return impl; }, ...{ log: () => 1 } }, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a method property is a factory',
    code: withHeader(lines('const r = await run(p, { store() { return impl; } });')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire({ store() { return impl; } }, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a call of a hinted function is a factory map',
    code: withHeader(lines('const r = await run(p, makeDeps(cfg));')),
    filename: 'src/sample.ts',
    options: [{ factoryMapImports: ['makeDeps'] }],
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<ReturnType<typeof makeDeps>> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(makeDeps(cfg), { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a provide passed to a call whose callee is not a name is standalone',
    code: withHeader(lines('const r = (0, f)(Effect.provide(p, deps));')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 18)],
    output: withHeader(lines('const r = (0, f)(provide(p, deps));')),
  },
  {
    name: '[migrate-run][T-1251] a provide inside runFork is owned by the runner',
    code: withHeader(lines('const r = Effect.runFork(Effect.provide(p, deps));')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunFork', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] other callee shapes and members',
    code: withHeader(
      lines(
        'const r = (a || b)(p);',
        'const s = Effect.runSyncExit(p);',
        'const t = Effect.runFork(p);',
        'const u = Effect.succeed(p);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 3, 11), reportAt('fallbackRunFork', 4, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] runSync of a plain function call is unwrapped',
    code: withHeader(lines('const f = (k: string) => k;', "const v = Effect.runSync(f('a'));")),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunSyncUnwrap', 3, 11)],
    output: withHeader(lines('const f = (k: string) => k;', "const v = f('a');")),
  },
  {
    name: '[migrate-run][T-1251] runSync outside an async function falls back and inside one keeps its options',
    code: withHeader(
      lines(
        'function g() { return Effect.runSync(p); }',
        'async function h() { return Effect.runSync(p, o); }',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 2, 23), reportAt('autoRun', 3, 29)],
    output: withHeader(
      lines(
        'function g() { return Effect.runSync(p); }',
        'async function h() { return unwrap(await run(p, {}, o)); }',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-run][T-1251] a destructured flip reads the failure without a tag',
    code: withHeader(lines('const { message } = await Effect.runPromise(Effect.flip(write));')),
    filename: 'src/sample.test.ts',
    errors: [reportAt('autoRun', 2, 21)],
    output: withHeader(
      lines(
        "const { message } = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a flip with two arguments falls back',
    code: withHeader(lines('const e = await Effect.runPromise(Effect.flip(write, extra));')),
    filename: 'src/sample.test.ts',
    errors: [reportAt('fallbackFlipTag', 2, 17)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a flip assigned to an existing variable reads the failure without a tag',
    code: withHeader(
      lines(
        'let e;',
        'e = await Effect.runPromise(Effect.flip(write));',
        'expect(e).toBeInstanceOf(Boom);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [reportAt('autoRun', 3, 5)],
    output: withHeader(
      lines(
        'let e;',
        "e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'expect(e).toBeInstanceOf(Boom);',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] a flip in a for initialiser reads the failure without a tag',
    code: withHeader(
      lines(
        "for (const e = await Effect.runPromise(Effect.flip(write)); ; ) { expect(e._tag).toBe('X'); }",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [reportAt('autoRun', 2, 16)],
    output: withHeader(
      lines(
        "for (const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r))); ; ) { expect(e._tag).toBe('X'); }",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] only a plain tag assertion on the flipped variable names the tag',
    code: withHeader(
      lines(
        'const e = await Effect.runPromise(Effect.flip(write));',
        'expect(e).toBeInstanceOf(mod.Boom);',
        'expect(other).toBeInstanceOf(Boom);',
        "expect(e.kind).toBe('x');",
        'expect(e._tag).toBe(tagVar);',
        "expect(e._tag)['toBe']('Y');",
        "assert(e).toBe('Z');",
        "expect(e._tag).toEqual('Boom');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: withHeader(
      lines(
        "const e = expectFailure(await run(write, {}), 'Boom');",
        'expect(e).toBeInstanceOf(mod.Boom);',
        'expect(other).toBeInstanceOf(Boom);',
        "expect(e.kind).toBe('x');",
        'expect(e.name).toBe(tagVar);',
        "expect(e.name)['toBe']('Y');",
        "assert(e).toBe('Z');",
        "expect(e.name).toEqual('Boom');",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] only tag keys of recognised expectations on the flipped variable are renamed',
    code: withHeader(
      lines(
        'const e = await Effect.runPromise(Effect.flip(write));',
        "expect(e).toHaveProperty('message');",
        `expect(e).toHaveProperty("_tag", 'A');`,
        "expect(e).toMatchObject({ ...base, _tag: 'B' });",
        "expect(e).toMatchObject(expect.anything({ _tag: 'D' }));",
        "expect(e).toMatchObject(other.objectContaining({ _tag: 'E' }));",
        'expect(e).toBeDefined();',
        'expect(e).toContain(x);',
        "expect(e)[m]({ _tag: 'F' });",
        "expect().toEqual({ _tag: 'G' });",
        'expect(e).toEqual(base);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: withHeader(
      lines(
        "const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(e).toHaveProperty('message');",
        `expect(e).toHaveProperty("name", 'A');`,
        "expect(e).toMatchObject({ ...base, name: 'B' });",
        "expect(e).toMatchObject(expect.anything({ _tag: 'D' }));",
        "expect(e).toMatchObject(other.objectContaining({ _tag: 'E' }));",
        'expect(e).toBeDefined();',
        'expect(e).toContain(x);',
        "expect(e)[m]({ _tag: 'F' });",
        "expect().toEqual({ _tag: 'G' });",
        'expect(e).toEqual(base);',
      ),
    ),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
