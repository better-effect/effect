import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run][SP-14] an already migrated factory run with retryFailedBuild false is left alone',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const r = await run(op('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] SP-15 a run whose deps are a plain object is left alone',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = await run(p, {});',
        "  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
        '  return r.value;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the unwrap form is already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const a = unwrap(await run(p, {}));',
        '  return run(p, {}).then(unwrap);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a runPromise method of another object',
    code: withHeader('client.runPromise(x);'),
  },
  {
    name: '[migrate-run] a local variable named Effect',
    code: lines(
      'const Effect = { runPromise: (x: number) => Promise.resolve(x) };',
      'Effect.runPromise(1);',
    ),
  },
  {
    name: '[migrate-run] plain values handed to run as deps stay',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1334] an exported module-level run gets its wiring in front of the export',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'export const r = await run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 24)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a run inside a function keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        '  return await run(p, flaky);',
        '}',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 16)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        "  return await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a taken wiring name keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        'const r = await run(p, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] two module-level runs of one map keep their wirings inside the wrappers',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const a = await run(p, flaky);',
        'const b = await run(q, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17), reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const a = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        "const b = await run(op<{ errors: ErrorOf<typeof q> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(q, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a map declared after the run keeps the wiring inside the wrapper',
    code: withHeader(
      lines('const r = await run(p, later);', 'const later = { store: () => impl };'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof later> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(later, { retryFailedBuild: false }).deps)))), {});",
        'const later = { store: () => impl };',
      ),
    ),
  },
  {
    name: '[migrate-run][SP-14] run options move after the empty deps and the wire call keeps retryFailedBuild false',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(p, flaky, { signal });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {}, { signal });",
      ),
    ),
  },
  {
    name: '[migrate-run] a provided op handed to run in a test moves the provided deps to the run argument',
    code: withHeader('const r = await run(Effect.provide(p, deps), {});'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRunProvide')],
    output: withHeader('const r = await run(p, deps);'),
  },
  {
    name: '[migrate-run] runPromise of a provided op in a test file',
    code: withHeader('expect(await Effect.runPromise(Effect.provide(p, deps))).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, deps).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] runPromise in app code becomes unwrap of an awaited run',
    code: withHeader(
      lines('async function main() {', '  const v = await Effect.runPromise(p);', '  use(v);', '}'),
    ),
    errors: [reportAt('autoRun', 3, 13)],
    output: withHeader(
      lines('async function main() {', '  const v = unwrap(await run(p, {}));', '  use(v);', '}'),
    ),
  },
  {
    name: '[migrate-run] return await of the runner',
    code: withHeader(lines('async function load() {', '  return await Effect.runPromise(p);', '}')),
    errors: [report('autoRun')],
    output: withHeader(lines('async function load() {', '  return unwrap(await run(p, {}));', '}')),
  },
  {
    name: '[migrate-run] a call used as an expression statement stays inside try',
    code: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    await Effect.runPromise(x);',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    unwrap(await run(x, {}));',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] options with a signal move to the third argument',
    code: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  await Effect.runPromise(p, { signal });',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  unwrap(await run(p, {}, { signal }));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a non-literal options identifier is copied',
    code: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  await Effect.runPromise(p, opts);',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  unwrap(await run(p, {}, opts));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a variable named r in the same block is left alone',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = await Effect.runPromise(p);',
        '  return r + v;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = unwrap(await run(p, {}));',
        '  return r + v;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the call is an operand of a conditional',
    code: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? await Effect.runPromise(p) : 0;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? unwrap(await run(p, {})) : 0;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runFork',
    code: withHeader('Effect.runFork(background);'),
    errors: [report('fallbackRunFork')],
    output: null,
  },
  {
    name: '[migrate-run] same output in oxlint, ESLint and rslint',
    code: withHeader('await expect(Effect.runPromise(program)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(program, {}).then(expectOk)).rejects.toThrow(/x/);'),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
