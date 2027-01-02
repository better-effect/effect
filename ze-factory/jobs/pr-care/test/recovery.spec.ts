import { describe, expect, it } from '@rstest/core';
import { failedCheckOf } from '../src/pull-facts.ts';
import { factsOfRow, passOf, rig, summaryText, writesOf } from './support/rig.ts';

const conflicted = { number: 70, body: 'Closes #7', conflict: true };
const issues = [{ number: 7 }];

describe('the evidence required for a return to the author', () => {
  it('[PCJ-35] [regression] a different branch loses its issue when either read lacks trust (invalid)', async () => {
    for (const patch of [{ stranger: true }, { fresh: { trusted: false } }]) {
      const r = rig({ pulls: [{ ...conflicted, branch: 'other', ...patch }], issues });
      await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
    }
  });
  it('refuses missing-link notices and conflict returns if either PR read is untrusted', async () => {
    for (const patch of [{ stranger: true }, { fresh: { trusted: false } }]) {
      for (const pull of [
        { number: 70, body: 'No issue.', branch: 'other' },
        { ...conflicted, branch: 'issue-7' },
      ]) {
        const r = rig({ pulls: [{ ...pull, ...patch }], issues });
        await passOf(r);
        expect(writesOf(r)).toStrictEqual([]);
      }
    }
  });
  it('[PCJ-36] [regression] the later result of a check in one run wins, with a missing time last (valid, exceptional)', () => {
    const failed = {
      name: 'Unit tests',
      status: 'failure',
      runId: 1,
      link: '',
      at: '2026-12-27T00:00:00Z',
    };
    const success = { name: 'Unit tests', status: 'success', runId: 1, link: '' };
    const later = { ...success, at: '2026-12-27T00:00:01Z' };
    expect(failedCheckOf([later, failed])).toBeUndefined();
    expect(failedCheckOf([failed, later])).toBeUndefined();
    expect(failedCheckOf([success, failed])).toBeUndefined();
    expect(failedCheckOf([failed, success])).toBeUndefined();
    expect(failedCheckOf([later, { ...failed, at: '2026-12-27T00:00:02Z' }])).toBe('Unit tests');
  });
  it('[PCJ-37] [regression] a failed read after a successful swap still counts the return (exceptional)', async () => {
    const r = rig({ pulls: [conflicted], issues });
    r.tracker.before('swapLabel', () => {
      r.tracker.failNext('issue', 'outage');
    });
    const plan = await passOf(r);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
    expect(summaryText(plan)).toContain('1 returned');
    expect(factsOfRow(plan, 70)).toContain('conflict');
    expect(factsOfRow(plan, 70)).not.toContain('not-read');
  });
  it('[PCJ-38] an uncertain write consumes a move without reporting an unconfirmed return (exceptional)', async () => {
    const numbered = Array.from({ length: 11 }, (_, n) => ({ number: n + 1 }));
    const pulls = numbered.map(({ number }) => ({
      number: number + 20,
      body: `Closes #${String(number)}`,
      conflict: true,
    }));
    for (const method of ['postComment', 'swapLabel'] as const) {
      const r = rig({ pulls, issues: numbered });
      r.tracker.failNext(method, 'outage', { applied: true });
      const plan = await passOf(r);
      expect(writesOf(r, 'postComment')).toHaveLength(10);
      expect(r.tracker.commentsOf(11)).toHaveLength(0);
      expect(factsOfRow(plan, 21)).toContain('not-read');
      expect(summaryText(plan)).toContain('9 returned');
    }
  });
});
