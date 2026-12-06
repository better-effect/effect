import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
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
    name: '[migrate-run][T-1251] a name declared twice is not followed',
    code: withHeader(
      lines('var m = { s: () => 1 };', 'var m = { s: () => 2 };', 'const r = await run(p, m);'),
    ),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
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
