import { basename } from 'node:path';
import { op } from '@better-effect/core';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckResult } from '../src/types.ts';
import {
  FILES,
  FIXED_SOURCE,
  LATE_SOURCE,
  SUBJECT,
  atGit,
  drive,
  expectBytes,
  failing,
  failureLine,
  changeDetail,
  head,
  idle,
  lateFiles,
  lateName,
  noProgressLine,
  passing,
  status,
  subjects,
} from './support/fix-agent-publish-fixtures.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';

const isCheckout = (cwd: string): boolean => basename(cwd).startsWith('.be-agent-');

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

function staleLiveCheck(dir: string): typeof check {
  const base = head(dir);
  let first: CheckResult | undefined;
  return (project, options, ports, plugin) =>
    op('stale-live-check')(async (ctx): Promise<CheckResult> => {
      const result = await ctx.use(check(project, options, ports, plugin));
      if (isCheckout(project.cwd)) return result;
      if (head(dir) !== base) return first ?? result;
      first ??= result;
      return result;
    });
}

const fewerInCheckout: typeof check = (project, options, ports, plugin) =>
  op('fewer-in-checkout')(async (ctx): Promise<CheckResult> => {
    const result = await ctx.use(check(project, options, ports, plugin));
    return isCheckout(project.cwd) ? { ...result, findings: result.findings.slice(1) } : result;
  });

describe('check --fix: progress is counted alike on both sides', () => {
  it('[AG-34] a checkout that sees fewer findings does not make an idle batch pass', async () => {
    const { dir, base, requests, outcome } = await drive({
      files: lateFiles(2),
      act: idle,
      hooks: () => ({ check: fewerInCheckout }),
    });
    expect(outcome.lines).toContain(noProgressLine(1, [2, 2]));
    expect([requests.length, head(dir), status(dir)]).toStrictEqual([1, base, '']);
  });

  it('[AG-34] a batch that does not lower the live count is rolled back', async () => {
    const hooks = (root: string) => ({ check: staleLiveCheck(root) });
    const { dir, base, requests, outcome } = await drive({ files: FILES, hooks });
    expect(outcome.lines).toContain(noProgressLine(1, [1, 1], [lateName(1)]));
    expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toStrictEqual([
      1,
      1,
      base,
      '',
    ]);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
  });

  it('[AG-34] a rollback that git refuses leaves the batch committed and says so', async () => {
    const { dir, outcome } = await drive({
      files: FILES,
      hooks: (root) => ({ check: staleLiveCheck(root) }),
      ports: atGit('update-ref', passing, failing),
    });
    expect(outcome.lines).toContain(
      failureLine(
        'batch 1 made no progress and is still committed',
        `see git log; ${changeDetail([1, 1], [lateName(1)])}`,
      ),
    );
    expect(subjects(dir)).toStrictEqual(['base', SUBJECT]);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });
});
