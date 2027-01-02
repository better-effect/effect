import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../../src/catalogue.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const header = "import { Effect, pipe } from 'effect';\n";
const direct = 'Effect.provide(program, [one, two])';
const fallback = report('fallbackLayerList');

function tagged(name: string): string {
  if (name.includes('[regression]')) return name;
  const close = name.indexOf(']');
  return `${name.slice(0, close + 1)} [regression]${name.slice(close + 1)}`;
}

function manual(name: string, code: string, imports = header): InvalidCase {
  return { name, code: `${imports}${code}`, errors: [fallback], output: null };
}

function ignored(name: string, code: string, imports = header): ValidCase {
  return { name: tagged(name), code: `${imports}${code}` };
}

function single(name: string, code: string, output: string): InvalidCase {
  return {
    name: tagged(name),
    code: `${header}${code}`,
    errors: [report('autoRunProvide')],
    output: `${header}${output}`,
  };
}

const valid: ValidCase[] = [
  ignored('[LPL-20] parameter', `function f(Effect) { return ${direct}; }`),
  ignored('[LPL-21] block', `{ const Effect = other; ${direct}; }`),
  ignored('[LPL-22] hoisted var', `function f() { if (x) { var Effect = other; } ${direct}; }`),
  ignored('[LPL-23] enum', `{ enum Effect { provide } ${direct}; }`),
  ignored(
    '[LPL-24] namespace',
    `namespace Outer { namespace Effect { export const provide = f; } export const x = ${direct}; }`,
  ),
  ignored('[LPL-25] [regression] other module', direct, "import { Effect } from 'another';\n"),
  ignored(
    '[LPL-26] type positions',
    'type F = typeof Effect.provide; interface A extends Effect.X {} class B implements Effect.X {} export type T = Effect.X | A;',
    "import type { Effect } from 'effect';\n",
  ),
  ignored(
    '[LPL-27] references and dynamic key',
    'const p = Effect.provide; send(p); export { p }; target = p; typeof Effect.provide; new Effect.provide([a]); Effect[key](x, [a]);',
  ),
  ignored('[LPL-28] text only', `const s = "Effect.provide('p', [a])"; // ${direct}`),
  ignored('[LPL-29] no argument and a spread', 'Effect.provide(); Effect.provide(...args);'),
  ignored(
    '[LPL-30] other curried values',
    "Effect.provide(''); Effect.provide({}); Effect.provide(1);",
  ),
  ignored('[LPL-31] already converted', 'provide(program, deps); run(program, deps);'),
];

const invalid: InvalidCase[] = [
  manual('[LPL-01] runPromise', `Effect.runPromise(${direct});`),
  manual('[LPL-02] standalone', direct),
  manual('[LPL-03] pipe', 'pipe(program, Effect.provide([one, two]));'),
  manual('[LPL-04] method pipe', 'program.pipe(Effect.provide([one, two]));'),
  manual('[LPL-05] core run', `run(${direct}, {}, { signal });`),
  manual('[LPL-06] named list', 'const layers = [one, two]; Effect.provide(program, layers);'),
  single('[LPL-07] single layer', 'Effect.provide(program, layer);', 'provide(program, layer);'),
  {
    name: '[LPL-08] [regression] runPromise of one layer',
    code: `${header}Effect.runPromise(Effect.provide(program, layer));`,
    errors: [report('autoRun')],
    output: `${header}run(program, layer).then(unwrap);`,
  },
  manual('[LPL-09] runSync', `async function f() { return Effect.runSync(${direct}); }`),
  manual('[LPL-10] exit', `const result = await Effect.runPromiseExit(${direct});`),
  manual('[LPL-11] renamed', 'E.provide(p, []);', "import { Effect as E } from 'effect';\n"),
  manual('[LPL-12] namespace', 'F.Effect.provide(p, [a]);', "import * as F from 'effect';\n"),
  manual(
    '[LPL-13] subpath',
    'give(p, [...layers]);',
    "import { provide as give } from 'effect/Effect';\n",
  ),
  manual('[LPL-14] computed', "Effect['provide'](p, [a]);"),
  manual('[LPL-15] wrappers', 'Effect.provide((program as P)!, (([a] as const)!) satisfies Deps);'),
  manual('[LPL-16] optional', 'Effect?.provide?.(obj?.p, [one?.layer]);'),
  manual('[LPL-17] adjacent comment', 'void Effect.provide(p,/*keep*/[a]);'),
  manual('[LPL-18] partially converted', `run(p, {});\r\n${direct};\r\n`),
  manual('[LPL-19] alias chain', 'const a = [x] as const, b = a; Effect.provide(p, b);'),
  {
    name: '[LPL-32] two calls',
    code: `${header}[${direct}, ${direct}];`,
    errors: [fallback, fallback],
    output: null,
  },
  manual('[LPL-33] wrapped runner', `await Effect.runPromise((${direct})!, { signal });`),
  manual('[LPL-34] nested in a single provide', `Effect.provide(${direct}, layer);`),
  {
    ...manual('[LPL-35] flipped test', `await Effect.runPromise(Effect.flip(${direct}));`),
    filename: 'src/check.test.ts',
  },
  manual(
    '[LPL-36] match operand',
    `await Effect.runPromise(Effect.match(${direct}, { onSuccess: ok, onFailure: fail }));`,
  ),
  single(
    '[LPL-37] inner layer hides array',
    'const layers = [a]; function f(layers) { return Effect.provide(p, layers); }',
    'const layers = [a]; function f(layers) { return provide(p, layers); }',
  ),
  single(
    '[LPL-38] cycle terminates',
    'const a = b, b = a; Effect.provide(p, b);',
    'const a = b, b = a; provide(p, b);',
  ),
  manual('[LPL-39] pipe under runner', 'Effect.runPromise(p.pipe(Effect.provide([a])));'),
  manual('[LPL-40] data last', 'const f = Effect.provide([one, two]);'),
  manual('[LPL-41] hidden output names', `function f(run, provide) { return ${direct}; }`),
  manual('[LPL-42] nested list in options-free run', `run(${direct}, {});`),
  manual('[LPL-45] conditional', 'Effect.provide(program, flag ? [one] : [two]);'),
  manual(
    '[LPL-46] wrapped choice through const',
    'const choice = flag ? layer : ([one] as const); Effect.provide(program, choice!);',
  ),
  manual('[LPL-47] curried options', 'Effect.provide([one, two], { local: true });'),
  manual('[LPL-48] direct options', 'Effect.provide(program, [one, two], { local: true });'),
  manual(
    '[LPL-49] runner with provide options',
    'Effect.runPromise(Effect.provide(program, [one, two], { local: true }));',
  ),
  manual(
    '[LPL-50] pipe with options',
    'pipe(program, Effect.provide([one, two], { local: true }));',
  ),
  manual(
    '[LPL-51] method with options',
    'program.pipe(Effect.provide([one, two], { local: true }));',
  ),
  single(
    '[LPL-52] choice of single layers',
    'Effect.provide(program, flag ? one : two);',
    'provide(program, flag ? one : two);',
  ),
  manual('[LPL-53] nullish default', 'Effect.provide(program, layers ?? [one]);'),
  manual('[LPL-54] logical left', 'Effect.provide(program, [one] || layer);'),
  manual('[LPL-55] logical right', 'Effect.provide(program, flag && [two]);'),
  manual(
    '[LPL-56] cycle leaves the other arm reachable',
    'const a = flag ? [one] : b, b = a; Effect.provide(program, b);',
  ),
  manual(
    '[LPL-57] nested callback',
    'pipe(program, Effect.flatMap((x) => other.pipe(Effect.provide([one, two]))));',
  ),
  manual(
    '[LPL-58] generator operand',
    'Effect.gen(function* () { return yield* program.pipe(Effect.provide([one, two])); });',
  ),
  single(
    '[LPL-59] condition is not a result',
    'Effect.provide(program, [one] ? layer : other);',
    'provide(program, [one] ? layer : other);',
  ),
  manual(
    '[LPL-60] sequence result under a runner',
    'Effect.runPromise(Effect.provide(program, (prepare(), [one])));',
  ),
  single(
    '[LPL-61] list nested in an object',
    'Effect.provide(program, { layers: [one] });',
    'provide(program, { layers: [one] });',
  ),
  manual(
    '[LPL-62] choice in the curried slot',
    'Effect.provide(flag ? [one] : layer, { local: false });',
  ),
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('layer list guidance', () => {
  it('[LPL-43] gives a manual replacement and the running guide', () => {
    expect(rowOf('migrate-run')?.messages['fallbackLayerList']).toStrictEqual({
      what: 'The layer list in `Effect.provide` cannot supply a deps object',
      fix: 'Pass the built services by hand in `provide(op, { db, log })`; see `#running`',
    });
  });
});
