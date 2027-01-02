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
  writeTree,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const FILE = 'src/state.ts';
const MANUAL = 'migrate-concurrency/manualObservable';
const MODULE = 'migrate-imports/fallbackModule';
const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;
const IMPORTS = "import { Effect, SubscriptionRef } from 'effect';";
const STREAMS = "import { Effect, Stream, SubscriptionRef } from 'effect';";
const SHOW = 'declare const show: (n: number) => void;';
const STATE = ['interface Job { readonly id: number }', 'type State = Job | null;'];

const program = (head: readonly string[], ...rows: string[]): string =>
  lines(
    ...head,
    'export const program = Effect.gen(function* () {',
    ...rows.map((row) => `  ${row}`),
    '});',
  );
const counted = (...rows: string[]): string =>
  program([STREAMS, SHOW], 'const count = yield* SubscriptionRef.make(0);', ...rows);

async function migrate(source: string) {
  const dir = await makeProject({ [FILE]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'kernel', 'sync']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  const done = await valueOfOp(runCodemod(options, realPorts));
  const residual = done.residual.map((site) => `${site.rule}/${site.messageID}`);
  return { dir, options, residual, text: await readFileText(dir, FILE) };
}

async function compiledText(source: string): Promise<string> {
  const { dir, options, residual, text } = await migrate(source);
  expect(residual, text).toStrictEqual([]);
  const args = [tscPath, '--noEmit', '--exactOptionalPropertyTypes', '-p', 'tsconfig.json'];
  const checked = await realPorts.exec.run(process.execPath, args, dir);
  expect(checked.stdout + checked.stderr, text).toBe('');
  expect((await valueOfOp(runCodemod(options, realPorts))).changedFiles).toStrictEqual([]);
  return text;
}

async function expectConverted(source: string, expected: readonly string[]): Promise<void> {
  expect(await compiledText(source)).toBe(lines(...expected));
}

async function expectPrinted(
  source: string,
  main: readonly string[],
  printed: string,
): Promise<string> {
  const { dir, residual, text } = await migrate(source);
  expect(residual, text).toStrictEqual([]);
  await writeTree(dir, { 'src/main.ts': lines(...main) });
  const args = ['--conditions=@better-effect/source', 'src/main.ts'];
  const ran = await realPorts.exec.run(process.execPath, args, dir);
  expect(ran.stdout, ran.stderr + text).toBe(`${printed}\n`);
  return text;
}

const MARKER =
  '/** @deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-capacity) */';
const made = (name: string, indent = '  '): readonly string[] => [
  `${indent}const ${name}Changes = topic<typeof ${name}.current>(${MARKER} Number.MAX_SAFE_INTEGER, { replay: 1 });`,
  `${indent}${name}Changes.tryPublish(${name}.current);`,
];
const CORE = (names: string): readonly string[] => [
  `import { ${names} } from '@better-effect/core';`,
  "import { topic } from '@better-effect/sync';",
];
const COUNT = ['  const count = { current: 0 };', ...made('count')];

describe('codemod over observable values', () => {
  it(
    '[OBV-50] reads and changes of a value made in a generator',
    async () => {
      await expectConverted(
        program(
          [IMPORTS],
          'const count = yield* SubscriptionRef.make(0);',
          'yield* SubscriptionRef.set(count, 1);',
          'yield* SubscriptionRef.update(count, (n) => n + 1);',
          'const before = yield* SubscriptionRef.getAndUpdate(count, (n) => n + 1);',
          'const after = yield* SubscriptionRef.setAndGet(count, before * 2);',
          'return after + (yield* SubscriptionRef.get(count));',
        ),
        [
          ...CORE('op'),
          "export const program = op('program')(async () => {",
          ...COUNT,
          '  count.current = 1; countChanges.tryPublish(count.current);',
          '  count.current = ((n) => n + 1)(count.current); countChanges.tryPublish(count.current);',
          '  const before = count.current; count.current = ((n) => n + 1)(count.current); countChanges.tryPublish(count.current);',
          '  count.current = before * 2; countChanges.tryPublish(count.current); const after = count.current;',
          '  return after + (count.current);',
          '});',
        ],
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-51] a module value and a boolean type-check',
    async () => {
      await expectConverted(
        lines(
          IMPORTS,
          'const ready = Effect.runSync(SubscriptionRef.make(false));',
          'export const start = Effect.gen(function* () {',
          '  yield* SubscriptionRef.set(ready, true);',
          '});',
        ),
        [
          ...CORE('op'),
          'const ready = { current: false };',
          ...made('ready', ''),
          "export const start = op('start')(async () => {",
          '  ready.current = true; readyChanges.tryPublish(ready.current);',
          '});',
        ],
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-57] two values in one file share one import',
    async () => {
      await expectConverted(
        lines(
          IMPORTS,
          'const a = Effect.runSync(SubscriptionRef.make(0));',
          'const b = Effect.runSync(SubscriptionRef.make(0));',
          'export const start = Effect.gen(function* () {',
          '  yield* SubscriptionRef.set(a, 1);',
          '  yield* SubscriptionRef.set(b, 2);',
          '});',
        ),
        [
          ...CORE('op'),
          'const a = { current: 0 };',
          ...made('a', ''),
          'const b = { current: 0 };',
          ...made('b', ''),
          "export const start = op('start')(async () => {",
          '  a.current = 1; aChanges.tryPublish(a.current);',
          '  b.current = 2; bChanges.tryPublish(b.current);',
          '});',
        ],
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-60] a union that one function changes and another reads type-checks',
    async () => {
      await expectConverted(
        lines(
          IMPORTS,
          ...STATE,
          'const job = Effect.runSync(SubscriptionRef.make<State>(null));',
          'export const start = Effect.gen(function* () {',
          '  yield* SubscriptionRef.set(job, { id: 1 });',
          '});',
          'export const read = Effect.gen(function* () {',
          '  const now = yield* SubscriptionRef.get(job);',
          '  return now === null ? 0 : now.id;',
          '});',
        ),
        [
          ...CORE('op'),
          ...STATE,
          'const job: { current: State } = { current: null };',
          ...made('job', ''),
          "export const start = op('start')(async () => {",
          '  job.current = { id: 1 }; jobChanges.tryPublish(job.current);',
          '});',
          "export const read = op('read')(async () => {",
          '  const now = job.current;',
          '  return now === null ? 0 : now.id;',
          '});',
        ],
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-52] a subscriber after a change gets the current value first',
    async () => {
      const source = lines(
        STREAMS,
        'const count = Effect.runSync(SubscriptionRef.make(0));',
        'export const change = Effect.gen(function* () {',
        '  yield* SubscriptionRef.update(count, (n) => n + 1);',
        '});',
        'export const watch = (seen: number[]) => Effect.gen(function* () {',
        '  yield* Stream.runForEach(SubscriptionRef.changes(count), (n) => Effect.sync(() => { seen.push(n); }));',
        '});',
      );
      await expectPrinted(
        source,
        [
          "import { run } from '@better-effect/core';",
          "import { change, watch } from './state.ts';",
          'const turn = async () => new Promise<void>((resolve) => { setTimeout(resolve, 20); });',
          'const stop = new AbortController();',
          'const first: number[] = [];',
          'const second: number[] = [];',
          'const one = run(watch(first), {}, { signal: stop.signal });',
          'await turn();',
          'await run(change);',
          'const two = run(watch(second), {}, { signal: stop.signal });',
          'await turn();',
          'await run(change);',
          'await turn();',
          "stop.abort(new Error('stop'));",
          'console.log(JSON.stringify([first, second, (await one).kind, (await two).kind]));',
        ],
        '[[0,1,2],[1,2],"aborted","aborted"]',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-122] a line comment in a returned read keeps the returned value',
    async () => {
      const text = await expectPrinted(
        counted('return yield* SubscriptionRef.get(', '  count, // jobs', ');'),
        [
          "import { run } from '@better-effect/core';",
          "import { program } from './state.ts';",
          'console.log(JSON.stringify(await run(program)));',
        ],
        '{"kind":"ok","value":0}',
      );
      expect(text).toContain('  return (// jobs\ncount.current);\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OBV-53] a forked subscriber becomes an op with its own subscription',
    async () => {
      await expectConverted(
        counted(
          'yield* Effect.fork(SubscriptionRef.changes(count).pipe(Stream.runForEach((n) => Effect.sync(() => show(n)))));',
          'yield* SubscriptionRef.set(count, 1);',
        ),
        [
          ...CORE('op, scope'),
          SHOW,
          "export const program = op('program')(async ({ use }) => {",
          ...COUNT,
          '  await use(scope(async (s) => {',
          "    s.spawn(op('countChanges')(async (ctx) => {",
          '      using updates = countChanges.subscribe();',
          '      for (;;) {',
          '        const value = await updates.receive({ signal: ctx.signal });',
          '        if (value === undefined) return;',
          "        await ctx.use(((n) => op('state_L7')(async () => show(n)))(value));",
          '      }',
          '    }));',
          '    count.current = 1; countChanges.tryPublish(count.current);',
          "  }, { onExit: 'abort' }));",
          '});',
        ],
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const FORMS: readonly (readonly [string, string, readonly string[]])[] = [
    [
      '[OBV-102] an updater and a callback with no parameter',
      counted(
        'yield* SubscriptionRef.update(count, () => 1);',
        'yield* Stream.runForEach(SubscriptionRef.changes(count), () => Effect.sync(() => show(1)));',
      ),
      ['count.current = (() => 1)(); countChanges.tryPublish(count.current);', 'show(1)))());'],
    ],
    [
      '[OBV-103] a type parameter that extends object',
      lines(
        IMPORTS,
        'export const hold = <T extends object>(first: T, next: T) => Effect.gen(function* () {',
        '  const cell = yield* SubscriptionRef.make(first);',
        '  yield* SubscriptionRef.set(cell, next);',
        '});',
      ),
      ['cell.current = next; cellChanges.tryPublish(cell.current);'],
    ],
    [
      '[OBV-108] an updater of a literal union, a spread, and a union that a loop changes',
      lines(
        IMPORTS,
        "type Status = 'idle' | 'busy';",
        "const status = Effect.runSync(SubscriptionRef.make<Status>('idle'));",
        'const point = Effect.runSync(SubscriptionRef.make({ x: 0, y: 0 }));',
        'export const turn = Effect.gen(function* () {',
        "  yield* SubscriptionRef.update(status, (s) => (s === 'idle' ? 'busy' : 'idle'));",
        '  yield* SubscriptionRef.update(point, (p) => ({ ...p, x: 1 }));',
        '});',
        'export const cycle = Effect.gen(function* () {',
        "  for (const next of ['busy', 'idle'] as const) yield* SubscriptionRef.set(status, next);",
        '});',
      ),
      [
        "status.current = ((s) => (s === 'idle' ? 'busy' : 'idle'))(status.current);",
        'point.current = ((p) => ({ ...p, x: 1 }))(point.current);',
        '{ status.current = next; statusChanges.tryPublish(status.current); }',
      ],
    ],
  ];

  it.each(FORMS)(
    '%s type-checks',
    async (_name, source, parts) => {
      expect(parts).not.toHaveLength(0);
      const text = await compiledText(source);
      for (const part of parts) expect(text).toContain(part);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const KEPT: readonly (readonly [string, string, readonly string[]])[] = [
    [
      '[OBV-54] a modify',
      counted('return yield* SubscriptionRef.modify(count, (n) => [n, n + 1]);'),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-55] an update that waits',
      counted('yield* SubscriptionRef.updateEffect(count, (n) => Effect.succeed(n + 1));'),
      [MODULE, MANUAL],
    ],
    ['[OBV-56] a value passed on', counted('return count;'), [MODULE, MANUAL]],
    [
      '[OBV-58] a value whose type holds undefined',
      program(
        [STREAMS, 'declare const find: () => number | undefined;'],
        'const count = yield* SubscriptionRef.make(find());',
        'yield* SubscriptionRef.set(count, 1);',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-59] a named union that one function changes and reads',
      program(
        [STREAMS, ...STATE],
        'const job = yield* SubscriptionRef.make<State>(null);',
        'yield* SubscriptionRef.set(job, null);',
        'const now = yield* SubscriptionRef.get(job);',
        'return now === null ? 0 : now.id;',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-88] a boolean that one function changes and reads',
      program(
        [STREAMS],
        'const ready = yield* SubscriptionRef.make(false);',
        'yield* SubscriptionRef.set(ready, true);',
        'return (yield* SubscriptionRef.get(ready)) === false;',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-104] a named union that one function reads twice',
      program(
        [STREAMS, ...STATE],
        'const job = yield* SubscriptionRef.make<State>(null);',
        'if ((yield* SubscriptionRef.get(job)) !== null) return 0;',
        'const now = yield* SubscriptionRef.get(job);',
        'return now === null ? 0 : now.id;',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-105] a boolean that one function reads twice',
      program(
        [STREAMS],
        'const ready = yield* SubscriptionRef.make(false);',
        'if ((yield* SubscriptionRef.get(ready)) === true) return 0;',
        'return (yield* SubscriptionRef.get(ready)) === true ? 1 : 2;',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-106] a number that one function compares twice',
      counted(
        'if ((yield* SubscriptionRef.get(count)) !== 0) return 0;',
        'return (yield* SubscriptionRef.get(count)) === 1 ? 1 : 2;',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-107] a type parameter with no constraint',
      lines(
        STREAMS,
        'export const hold = <T>(first: T, next: T) => Effect.gen(function* () {',
        '  const cell = yield* SubscriptionRef.make(first);',
        '  yield* SubscriptionRef.set(cell, next);',
        '});',
      ),
      [MODULE, MANUAL],
    ],
    [
      '[OBV-123] an Option as the value',
      program(
        ["import { Effect, Option, SubscriptionRef } from 'effect';"],
        'const cell = yield* SubscriptionRef.make(Option.some(1));',
        'yield* SubscriptionRef.set(cell, Option.none());',
      ),
      [MANUAL, 'migrate-option/fallbackRepresentation', 'migrate-option/fallbackRepresentation'],
    ],
  ];

  it.each(KEPT)(
    '%s keeps each call and has one report of this rule',
    async (_name, source, reports) => {
      const { residual, text } = await migrate(source);
      expect(residual, text).toStrictEqual(reports);
      expect(text).toContain(' = await use(SubscriptionRef.make');
      expect(text).not.toContain('tryPublish');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
