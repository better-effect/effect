import { describe, expect, it } from '@rstest/core';
import type { SubIssue } from '@better-effect/zf-ports';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { closedNumbers, comment, iso, MINUTE, rigOf, writes } from './fixtures/close-rig.ts';

const row = (number: number): SubIssue => ({
  number,
  open: false,
  reason: 'completed',
  closedAt: iso(SAMPLE_TIME - 49 * 60 * MINUTE),
});
const evidence = 'Finished: all 1 sub-issues of this epic are closed.\n- #100 (completed)';
function seeded(body = '', standing = false) {
  const epic = { number: 1, title: 'Example', labels: ['epic'], body, subIssues: 1 };
  const rows = [row(100)];
  const rig = rigOf(
    [epic, { number: 9, title: 'Referenced work' }, { number: 102, title: 'Other work' }],
    {
      finishedParents: [epic],
      subIssues: { 1: rows },
      comments: { 1: standing ? [comment(1, evidence)] : [] },
    },
  );
  return { rig, rows };
}
describe('parent safety: unit tests generated from this BDD description: Given a finished epic, When a child changes or a dependency is unclear, Then the job withholds the close', () => {
  it('[CFM-32] a new open child arrives during the evidence comment (exceptional)', async () => {
    const { rig, rows } = seeded();
    rig.tracker.before('postComment', () => {
      rows.push({ ...row(102), open: true });
    });
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment']);
  });
  it('[CFM-33] prior evidence does not bypass a fresh check of the family (exceptional)', async () => {
    for (const next of [
      row(102),
      { ...row(100), open: true },
      { ...row(100), closedAt: iso(SAMPLE_TIME) },
      { ...row(100), openBelow: 1 },
      { ...row(100), repository: 'elsewhere/repo' },
    ]) {
      const { rig, rows } = seeded('', true);
      rig.tracker.before('issueStanding', () => {
        rows[0] = next;
      });
      await rig.pass();
      expect(writes(rig)).toStrictEqual([]);
    }
  });
  it('[CFM-34] the same count with a different previous roster is not evidence (invalid)', async () => {
    const { rig, rows } = seeded('', true);
    rows[0] = row(102);
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([]);
  });
  it('[CFM-35] dependency punctuation and ranges cannot hide open work (invalid)', async () => {
    for (const body of [
      'Depends on #100-#102',
      'Blocked by #100/#9',
      'Depends on #100-#103',
      'Depends on #100-#100',
      'Depends on #100–#102',
      'Depends on #100 - #102',
    ]) {
      const { rig } = seeded(body);
      await rig.pass();
      expect(closedNumbers(rig), body).toStrictEqual([]);
    }
  });
  it('[CFM-36] a close instruction on a dependency line needs a person, a task box follows its issue (invalid, valid)', async () => {
    for (const body of [
      '**Blocked by:** #100. Do not close this epic.',
      'Depends on #100. Keep this epic\nopen.',
    ]) {
      const { rig } = seeded(body);
      expect(await rig.pass()).toContain('epics for a person: #1');
      expect(closedNumbers(rig)).toStrictEqual([]);
    }
    const { rig } = seeded('- [ ] #100. Do not close this epic.');
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[1, 'completed']]);
  });
});
