import { afterAll, describe, expect, it } from '@rstest/core';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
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

const FILE = 'src/moves.ts';
const HEAD = [
  "import { Effect } from 'effect';",
  "import { TestClock } from 'effect/testing';",
  "import { run } from '@better-effect/core';",
  "import { fakeClock } from '@better-effect/test';",
  'declare const it: (title: string, body: () => Promise<void>) => void;',
];
const genOf = (step: string): string => `Effect.gen(function* () { yield* ${step}; })`;
const testOf = (clock: string, program: string): string =>
  `it('${clock}', async () => { const ${clock} = fakeClock(); await run(${program}, {}, { clock: ${clock} }); });`;

async function migrated(...rows: readonly string[]): Promise<string> {
  const dir = await makeProject({ [FILE]: [...HEAD, ...rows, ''].join('\n') });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  await valueOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, FILE);
  await valueOfOp(runCodemod(options, realPorts));
  expect(await readFileText(dir, FILE)).toBe(first);
  return first;
}

describe('codemod over a TestClock call and the clocks in scope', () => {
  it(
    '[VCP-01] a program in a module constant keeps its TestClock call',
    async () => {
      const text = await migrated(
        `const program = ${genOf('TestClock.adjust(1000)')};`,
        testOf('clock', 'program'),
      );
      expect(text).toContain('TestClock.adjust(1000)');
      expect(text).not.toContain('clock.advance');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VCP-02] two tests move their own clocks',
    async () => {
      const text = await migrated(
        testOf('clock', genOf('TestClock.adjust(1000)')),
        testOf('testClock', genOf('TestClock.adjust(2000)')),
      );
      expect(text).toContain('await clock.advance(1000)');
      expect(text).toContain('await testClock.advance(2000)');
      expect(text).not.toContain('typeof TestClock');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VCP-03] [regression] another member of TestClock keeps its types',
    async () => {
      const text = await migrated(
        `export const program = ${genOf('TestClock.withLive(Effect.void)')};`,
      );
      expect(text).toContain('TestClock.withLive(');
      expect(text).toContain('typeof TestClock.withLive');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

const DEPS_TEST = [
  "import { assertOk } from '@better-effect/test';",
  'const makeDeps = () => ({});',
  'const clock = makeDeps();',
  'const program = Effect.gen(function* () { return 1; });',
  'const other = program;',
  "it('a', async () => { const testClock = fakeClock(); assertOk(await run(Effect.provide(program, clock), {}, { clock: testClock })); });",
];

async function migrateProvided(...other: readonly string[]): Promise<string> {
  const dir = await makeProject({
    [FILE]: [...HEAD, ...DEPS_TEST, ...other, ''].join('\n'),
    'package.json': JSON.stringify({ type: 'module' }),
  });
  await linkWorkspace(dir, ['core', 'test']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  const first = await valueOfOp(runCodemod(options, realPorts));
  expect(first.errors).toStrictEqual([]);
  expect(first.residual).toStrictEqual([]);
  const text = await readFileText(dir, FILE);
  expect(text).not.toContain('Effect.provide');
  expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
  const second = await valueOfOp(runCodemod(options, realPorts));
  expect(second.errors).toStrictEqual([]);
  expect(second.residual).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
  return text;
}

describe('codemod over provided dependencies called clock', () => {
  it(
    '[VCP-04] [regression] module deps alone',
    async () => {
      expect(await migrateProvided()).toContain('run(program, clock, { clock: testClock })');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VCP-05] module deps beside a test clock with the same name',
    async () => {
      const text = await migrateProvided(
        "it('b', async () => { const clock = fakeClock(); assertOk(await run(other, {}, { clock })); });",
      );
      expect(text).toContain('run(program, clock, { clock: testClock })');
      expect(text).toContain('run(other, {}, { clock })');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
