import { afterAll, describe, expect, it, rs } from '@rstest/core';
import {
  FILES,
  LATE_SOURCE,
  USER_LATE,
  atGit,
  drive,
  editing,
  expectBytes,
  expectNoCheckout,
  failing,
  failureLine,
  head,
  lateName,
  staged,
  status,
} from './support/fix-agent-publish-fixtures.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

describe('check --fix: a publication command that fails', () => {
  for (const [command, start] of [
    ['commit-tree', 'could not apply batch 1'],
    ['update-ref', 'could not commit batch 1'],
  ] as const) {
    it(`[AG-33] a failed git ${command} leaves the tree at its start`, async () => {
      const ports = atGit(command, failing);
      const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
      expect(outcome.lines).toContain(failureLine(start, 'the batch was not applied'));
      expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
        1,
        base,
        '',
        '',
      ]);
      await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-33] a restore that git refuses is not forced', async () => {
    const ports = atGit('update-ref', editing(lateName(1), false, failing));
    const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
    expect(outcome.lines).toContain(
      failureLine('batch 1 is in the working tree but not committed', 'see git status'),
    );
    expect([outcome.exitCode, head(dir)]).toStrictEqual([1, base]);
    await expectBytes(dir, { [lateName(1)]: USER_LATE });
    expectNoCheckout(dir, requests);
  });
});
