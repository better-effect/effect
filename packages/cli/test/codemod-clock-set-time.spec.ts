import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

function source(argument: string): string {
  return [
    "import { TestClock } from 'effect';",
    "import { fakeClock } from '@better-effect/test';",
    '',
    'declare const use: (effect: unknown) => Promise<void>;',
    'declare const start: number;',
    '',
    'const clock = fakeClock({ now: 0 });',
    '',
    'export const jump = async (): Promise<void> => {',
    `  await use(TestClock.setTime(${argument}));`,
    '};',
    '',
  ].join('\n');
}

async function migrate(
  argument: string,
): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ 'src/jump.ts': source(argument) });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/jump.ts'], plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/jump.ts');
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/jump.ts') };
}

describe('codemod over TestClock.setTime with a Date', () => {
  it(
    '[T-1201] a constant Date becomes a number',
    async () => {
      const { first } = await migrate("new Date('2024-01-01T00:00:00Z')");
      expect(first).toContain('await clock.setTime(1704067200000);');
      expect(first).not.toContain('new Date');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1201] a second run changes nothing',
    async () => {
      const { first, second } = await migrate("new Date('2024-01-01T00:00:00Z')");
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1201] a computed Date reads its epoch milliseconds (exceptional)',
    async () => {
      const { first } = await migrate('new Date(start + 1000)');
      expect(first).toContain('await clock.setTime(new Date(start + 1000).getTime());');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
