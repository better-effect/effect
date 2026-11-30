/*
# Feature: codemod moves a fake clock with epoch milliseconds (T-1201)

BDD: ai-plans/bdd/eslint-plugin-yagni-effect/migrate-time.feature.md (setTime scenarios)

the codemod migrates `TestClock.setTime` with a Date (cli)
  Scenario: a constant Date becomes a number
    Given a file with a fake clock binding and `await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')))`
    When the codemod runs
    Then the file holds `clock.set(1704067200000)` and no `Date`

  Scenario: a second codemod run changes nothing (idempotent)

  Scenario: a computed Date reads its epoch milliseconds (exceptional)
    Given `TestClock.setTime(new Date(start + 1000))`
    When the codemod runs
    Then the file holds `clock.set(new Date(start + 1000).getTime())`

Unit tests are generated from this BDD description.
*/

import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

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
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await readFileText(dir, 'src/jump.ts');
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { first, second: await readFileText(dir, 'src/jump.ts') };
}

describe('codemod over TestClock.setTime with a Date', () => {
  it('[T-1201] a constant Date becomes a number', async () => {
    const { first } = await migrate("new Date('2024-01-01T00:00:00Z')");
    expect(first).toContain('await clock.set(1704067200000);');
    expect(first).not.toContain('new Date');
  });

  it('[T-1201] a second run changes nothing', async () => {
    const { first, second } = await migrate("new Date('2024-01-01T00:00:00Z')");
    expect(second).toBe(first);
  });

  it('[T-1201] a computed Date reads its epoch milliseconds (exceptional)', async () => {
    const { first } = await migrate('new Date(start + 1000)');
    expect(first).toContain('await clock.set(new Date(start + 1000).getTime());');
  });
});
