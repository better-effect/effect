import { afterAll, describe, expect, it, rs } from '@rstest/core';
import type { Ports } from '../src/ports.ts';
import { atGit, drive } from './support/fix-agent-publish-fixtures.ts';
import type { Step } from './support/fix-agent-publish-fixtures.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';

const FIXED_TIME = Object.freeze({ nowMs: () => 0 });
const PROGRESS_LINE = 'Preparing worktree (detached HEAD 0000000)';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

const refusingWith =
  (stderr: string): Step =>
  async () =>
    await Promise.resolve({ code: 128, stdout: '', stderr });

describe('check --fix: the isolated checkout', () => {
  it('[CO-01] two runs with the same clock time make checkouts in different folders', async () => {
    const ports = (dir: string): Ports => ({ ...atGit('none')(dir), clock: FIXED_TIME });
    const first = await drive({ ports });
    const second = await drive({ ports });
    expect(first.requests[0]?.repo).toBeDefined();
    expect(second.requests[0]?.repo).not.toBe(first.requests[0]?.repo);
  });

  const refusals: readonly (readonly [string, string, string])[] = [
    [
      '[CO-02] a refusal ends with the fatal line that follows the progress line',
      `${PROGRESS_LINE}\nfatal: '/taken' already exists\n`,
      "fatal: '/taken' already exists",
    ],
    [
      '[CO-03][regression] a refusal without a fatal or error line ends with its first line',
      `${PROGRESS_LINE}\nhint: more\n`,
      PROGRESS_LINE,
    ],
    [
      '[CO-04][regression] a silent refusal ends with the exit code of git',
      '',
      'git worktree exited with code 128',
    ],
  ];

  for (const [title, stderr, reason] of refusals) {
    it(title, async () => {
      const ports = atGit('worktree', refusingWith(stderr));
      const { requests, outcome } = await drive({ ports });
      expect(outcome.lines).toContain(
        `check --fix: batch 1 stopped: the isolated checkout could not be made: ${reason}`,
      );
      expect([outcome.exitCode, requests]).toStrictEqual([1, []]);
    });
  }
});
