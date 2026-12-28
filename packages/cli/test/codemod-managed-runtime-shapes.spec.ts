import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const FILE = 'src/sample.ts';
const RUNTIME =
  'const rt = ManagedRuntime.make(Layer.succeed(Store, { get: (id: string) => id.length }));';
const WIRED =
  "const rt = wire({ store: (): Store => ({ get: (id: string) => id.length }) }, { onBuildFailure: 'keep' });";
const HEAD = `import { Context, Data, Effect, Layer, ManagedRuntime } from 'effect';
class Boom extends Data.TaggedError('Boom')<{ readonly id: string }> {}
class Store extends Context.Tag('Store')<Store, { readonly get: (id: string) => number }>() {}
const load = (id: string) => Effect.gen(function* () {
  const store = yield* Store;
  if (id === 'bad') return yield* Effect.fail(new Boom({ id }));
  return store.get(id);
});
${RUNTIME}
`;
const RENAMED = HEAD.replace('ManagedRuntime }', 'ManagedRuntime as MR }').replace(
  'ManagedRuntime.make',
  'MR.make',
);
const SUBPATH = `import * as ManagedRuntime from 'effect/ManagedRuntime';\n${HEAD.replace(', ManagedRuntime }', ' }')}`;
const REASSIGNED = HEAD.replace('const rt', 'let rt');
const RUN = "export const a = rt.runPromise(load('a'));";
const CORE = "from '@better-effect/core';";
const KEPT_FINDING = ['migrate-services/fallbackLayer'];

const wrapped = (operand: string, query: string, line: number): string =>
  `run(op<{ errors: ErrorOf<${query}> | ErrorOf<typeof rt> }>('sample_L${String(line)}')(async ({ use }) => use(provide(${operand}, await use(rt)))), {})`;
const captured = (operand: string, line: number): string =>
  `run(((effect) => op<{ errors: ErrorOf<typeof effect> | ErrorOf<typeof rt> }>('sample_L${String(line)}')(async ({ use }) => use(provide(effect, await use(rt)))))(${operand}), {})`;
const loaded = (id = 'a', line = 10): string => `${captured(`load('${id}')`, line)}.then(unwrap)`;

interface Shape {
  readonly name: string;
  readonly source: string;
  readonly output: readonly string[];
  readonly findings?: readonly string[];
  readonly types?: 'clean' | 'gap';
  readonly importedOnce?: string;
}

const kept = (name: string, ...rows: readonly string[]): Shape => ({
  name,
  source: HEAD + rows.join('\n'),
  output: [RUNTIME, ...rows],
  findings: KEPT_FINDING,
});

const NAMES: readonly Shape[] = [
  {
    name: '[RTC-50] a runtime module that is imported under another name is rewritten',
    source: RENAMED + RUN,
    output: [WIRED, `export const a = ${loaded()};`],
    types: 'clean',
  },
  {
    name: '[RTC-51] a runtime module that is imported from its own path is rewritten',
    source: SUBPATH + RUN,
    output: [WIRED, `export const a = ${loaded('a', 11)};`],
    types: 'clean',
  },
  {
    name: '[RTC-52] parameters named run, op and ErrorOf give aliases and no spec, and tsc shows the gap',
    source: `${HEAD}export const a = (run: number, op: string, ErrorOf: string) => [run, op, ErrorOf, rt.runPromise(load('a'))];`,
    output: [
      WIRED,
      "export const a = (run: number, op: string, ErrorOf: string) => [run, op, ErrorOf, runOp(((effect) => opOp('sample_L10')(async ({ use }) => use(provide(effect, await use(rt)))))(load('a')), {}).then(unwrap)];",
    ],
    types: 'gap',
  },
  {
    name: '[RTC-53] a module that exports its own unwrap gets the import under an alias',
    source: `${HEAD}export const unwrap = 1;\n${RUN}`,
    output: [
      WIRED,
      'export const unwrap = 1;',
      `export const a = ${captured("load('a')", 11)}.then(unwrapOp);`,
    ],
    types: 'clean',
  },
  {
    name: '[RTC-54] a parameter that hides a function of the module gives the errors of the parameter',
    source: `${HEAD}export const a = (load: Effect.Effect<number, Boom>) => rt.runPromise(load);`,
    output: [
      WIRED,
      `export const a = (load: Op<number, Boom>) => ${wrapped('load', 'typeof load', 10)}.then(unwrap);`,
    ],
    types: 'clean',
  },
  {
    name: '[RTC-69] a run that the file imports already is imported once',
    source: `import { run } ${CORE}\n${HEAD}${RUN}\nexport const used = run;`,
    output: [WIRED, `export const a = ${loaded('a', 11)};`, 'export const used = run;'],
    types: 'clean',
    importedOnce: 'run',
  },
  {
    name: '[RTC-70] a type import of ErrorOf that the file has already is reused',
    source: `import type { ErrorOf } ${CORE}\n${HEAD}${RUN}\nexport type E = ErrorOf<typeof load>;`,
    output: [
      WIRED,
      `export const a = ${loaded('a', 11)};`,
      'export type E = ErrorOf<typeof load>;',
    ],
    types: 'clean',
    importedOnce: 'ErrorOf',
  },
];

const REFERENCES: readonly Shape[] = [
  kept(
    '[RTC-55][regression] a run inside the operand of a run leaves the runtime as it is',
    "export const a = async () => rt.runPromise(load(String(await rt.runPromise(load('a')))));",
  ),
  kept(
    '[RTC-57][regression] a runtime that a type reads stays as it is',
    RUN,
    'export type R = typeof rt;',
  ),
  kept(
    '[RTC-58][regression] a runtime behind a non-null assertion stays as it is',
    "export const a = rt!.runPromise(load('a'));",
  ),
  kept(
    '[RTC-62][regression] a member that is read by a string key stays as it is',
    "export const a = rt['runPromise'](load('a'));",
  ),
  kept(
    '[RTC-63][regression] a runtime that is taken apart stays as it is',
    'export const { runPromise } = rt;',
  ),
  kept(
    '[RTC-64][regression] a runtime that gets a second name stays as it is',
    'const again = rt;',
    "export const a = again.runPromise(load('a'));",
  ),
  kept(
    '[RTC-65][regression] a runtime that the module exports by a list stays as it is',
    RUN,
    'export { rt };',
  ),
  {
    name: '[RTC-66][regression] a runtime that is assigned again stays as it is',
    source: `${REASSIGNED}${RUN}\nrt = rt;`,
    output: [RUNTIME.replace('const rt', 'let rt'), RUN, 'rt = rt;'],
    findings: KEPT_FINDING,
  },
];

const CALLS: readonly Shape[] = [
  {
    name: '[RTC-56] two runs in one statement are both rewritten',
    source: `${HEAD}export const a = Promise.all([rt.runPromise(load('a')), rt.runPromise(load('b'))]);`,
    output: [WIRED, `export const a = Promise.all([${loaded('a')}, ${loaded('b')}]);`],
    types: 'clean',
  },
  {
    name: '[RTC-59] parentheses around the runtime and around the operand change nothing',
    source: `${HEAD}export const a = (rt).runPromise((load('a')));`,
    output: [WIRED, `export const a = ${loaded()};`],
    types: 'clean',
  },
  {
    name: '[RTC-60] an optional call of the runtime is rewritten',
    source: `${HEAD}export const a = rt?.runPromise(load('a'));`,
    output: [WIRED, `export const a = ${loaded()};`],
    types: 'clean',
  },
  {
    name: '[RTC-61] an operand with a type assertion carries no spec and tsc shows the gap',
    source: `${HEAD}export const a = rt.runPromise(load('a') as Effect.Effect<number, Boom, Store>);`,
    output: [
      WIRED,
      "export const a = run(((effect) => op('sample_L10')(async ({ use }) => use(provide(effect, await use(rt)))))(load('a') as Op<number, Boom, { store: Store }>), {}).then(unwrap);",
    ],
    types: 'gap',
  },
  {
    name: '[RTC-67] a comment inside the call moves to the front of the runtime statement',
    source: `${HEAD}export const a = rt.runPromise(/* why */ load('a'));`,
    output: [`/* why */ ${WIRED}`, `export const a = ${loaded()};`],
    types: 'clean',
  },
  {
    name: '[RTC-68] a call that is only the text of a string is neither rewritten nor reported',
    source: `${HEAD}${RUN}\nexport const s = "rt.runFork(load('a'))";`,
    output: [WIRED, `export const a = ${loaded()};`, `export const s = "rt.runFork(load('a'))";`],
  },
  {
    name: '[RTC-71] calls in a file without semicolons are rewritten',
    source: `${HEAD}export const a = rt.runPromise(load('a'))\nexport const b = rt.dispose()`,
    output: [WIRED, `export const a = ${loaded()}`, 'export const b = rt[Symbol.asyncDispose]()'],
    types: 'clean',
  },
  {
    name: '[RTC-72] an operand of the type any is rewritten',
    source: `${HEAD}declare const x: any;\nexport const a = rt.runPromise(x);`,
    output: [
      WIRED,
      'declare const x: any;',
      `export const a = ${wrapped('x', 'typeof x', 11)}.then(unwrap);`,
    ],
    types: 'clean',
  },
  {
    name: '[RTC-73] a call of a generic function keeps the type of the promise',
    source: `${HEAD}const pass = <A>(value: A) => Effect.succeed(value);\nexport const a: Promise<number> = rt.runPromise(pass(1));`,
    output: [
      WIRED,
      "const pass = <A>(value: A) => op('pass')(async () => value);",
      `export const a: Promise<number> = ${captured('pass(1)', 11)}.then(unwrap);`,
    ],
    types: 'clean',
  },
];

const RUNTIME_ROW = /\b(?:const|let) rt = /u;

const fromRuntime = (text: string): readonly string[] => {
  const rows = text.split('\n');
  return rows.slice(
    Math.max(
      0,
      rows.findIndex((row) => RUNTIME_ROW.test(row)),
    ),
  );
};

const importsOf = (text: string, name: string): number =>
  text
    .split(';')
    .filter((statement) => statement.trimStart().startsWith('import '))
    .filter((statement) => statement.split(/[^\w$]+/u).includes(name)).length;

async function expectTypes(dir: string, types: Shape['types']): Promise<void> {
  if (types === undefined) return;
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  const output = ran.stdout + ran.stderr;
  if (types === 'clean') {
    expect(output).toBe('');
    expect(ran.code).toBe(0);
    return;
  }
  expect(output).toContain('error TS2345');
  expect(ran.code).not.toBe(0);
}

async function expectShape(shape: Shape): Promise<void> {
  const dir = await makeProject({
    [FILE]: `${shape.source}\n`,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  const result = await valueOfOp(runCodemod(options, realPorts));
  const text = await readFileText(dir, FILE);
  expect(result.errors).toStrictEqual([]);
  expect(fromRuntime(text)).toStrictEqual([...shape.output, '']);
  expect(result.residual.map((site) => `${site.rule}/${site.messageID}`)).toStrictEqual(
    shape.findings ?? [],
  );
  if (shape.importedOnce !== undefined) expect(importsOf(text, shape.importedOnce)).toBe(1);
  await expectTypes(dir, shape.types);
  const again = await valueOfOp(runCodemod(options, realPorts));
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
}

describe('codemod over the syntax shapes of managed runtime calls', () => {
  for (const shape of [...NAMES, ...REFERENCES, ...CALLS]) {
    it(
      shape.name,
      async () => {
        await expectShape(shape);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
