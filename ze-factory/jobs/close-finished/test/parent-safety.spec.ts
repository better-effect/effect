import { describe, expect, it } from '@rstest/core';
import { closeFinishedJob } from '../src/job.ts';
import type { SubIssue } from '@better-effect/zf-ports';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { closedNumbers, comment, iso, MINUTE, rigOf, value, writes } from './fixtures/close-rig.ts';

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
  it('[CFM-37] a checklist-only issue reopens while evidence is posted (exceptional)', async () => {
    const { rig } = seeded('- [ ] #9');
    const closed = rigOf([{ number: 9, title: 'Referenced work', state: 'closed' }]);
    let reopened = false;
    rig.tracker.before('postComment', () => {
      reopened = true;
    });
    const tracker = {
      ...rig.tracker,
      issue: (n: number) => (n === 9 && !reopened ? closed.tracker.issue(n) : rig.tracker.issue(n)),
    };
    await value(closeFinishedJob.prepare({ ...rig.ports, tracker }, rig.kit.pass));
    expect(writes(rig)).toStrictEqual(['postComment']);
  });
  it('[CFM-38] a new dependency arrives after the board read (exceptional)', async () => {
    for (const standing of [false, true]) {
      const { rig } = seeded('', standing);
      rig.tracker.before(standing ? 'issueStanding' : 'postComment', async () => {
        await value(rig.tracker.addDependency(1, 9));
      });
      await rig.pass();
      expect(rig.tracker.dependenciesOf(1)).toStrictEqual([9]);
      expect(closedNumbers(rig)).toStrictEqual([]);
    }
  });
  it('[CFM-39] a failed dependency refresh keeps the epic open until the next pass (exceptional)', async () => {
    const { rig } = seeded();
    rig.tracker.before('postComment', () => {
      rig.tracker.failNext('dependencies', 'outage');
    });
    expect(await rig.pass()).toContain('epics failed: #1');
    expect(writes(rig)).toStrictEqual(['postComment']);
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
  });
});
