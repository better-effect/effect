import { it, expect } from '@rstest/core';
import { samplePull } from '@better-effect/zf-testkit';
import { reportJob } from './support/report-job-world.ts';
import { SHA } from './support/report-world.ts';
import { when } from './support/queue-world.ts';

it('holds merge advice for incomplete and unhealthy checks even on a clean head', async () => {
  const notes = [when(4, 8, `READY FOR OWNER MERGE sha=${SHA}`)];
  for (const status of ['in_progress', 'timed_out', 'error', 'unknown', 'cancelled', 'success']) {
    const pull = samplePull(50, {
      branch: 'issue-1',
      headSha: SHA,
      mergeable: 'true',
      mergeState: 'clean',
      checks: [{ name: 'CI', status, link: '', runId: null }],
    });
    const body = await reportJob({ notes, merge: 'clean', tracker: { pulls: [pull] } }).write();
    expect(body.includes('Merge #50')).toBe(status === 'success');
  }
});
it('matches a Never line only to the answered question within a shared comment', async () => {
  const ask = when(1, 8, '## Q516: Push?\nNever: person-acts\n## Q517: Other?');
  const other = when(2, 7, 'ANSWER (Q517, owner desk): A.');
  const held = when(3, 6, 'ANSWER (Q516, owner desk): B.');
  expect(await reportJob({ notes: [ask, other] }).write()).not.toContain(other.url);
  expect(await reportJob({ notes: [ask, other, held] }).write()).toContain(held.url);
});
