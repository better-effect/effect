import { describe, expect, it } from '@rstest/core';
import {
  CORE_RULE,
  ORDER_RULES,
  renderFollowUp,
  renderOrder,
} from '../agent-director/src/work-order-text.ts';
import { sampleOrder } from './support/agent-director/fixtures.ts';

const HEADINGS = [
  '# Work order',
  '## Who you are',
  '## Where you work',
  '## What you do',
  '## Your inputs',
  '## Rules',
  '## How you answer',
];

function orderWith(patch: Parameters<typeof sampleOrder>[0] = {}): string {
  return renderOrder(sampleOrder({ rules: ORDER_RULES, ...patch }));
}

describe('work-order-text: unit tests generated from this BDD description: Given a work order, When it is rendered, Then six parts stand in order, the worktree, the entry in the main clone, each input, the seven rules and the answer are named, a read-only run says so, no null or undefined is printed, and a follow-up names what was asked, each file or failure, and where to go on', () => {
  it('[ADWX-01] the six headings stand in the order of the template', () => {
    const text = orderWith();
    const at = HEADINGS.map((heading) => text.indexOf(heading));
    expect(at.every((position) => position >= 0)).toBe(true);
    expect([...at].toSorted((a, b) => a - b)).toStrictEqual(at);
  });

  it('[ADWX-02] each rule is numbered from 1 to 10', () => {
    const text = orderWith();
    for (const [at, rule] of ORDER_RULES.entries()) {
      expect(text).toContain(`${String(at + 1)}. ${rule}`);
    }
    expect(ORDER_RULES).toHaveLength(10);
  });

  it('[ADWX-10] the rules hold the two hard rules of worktree.md: no clone, copy or worktree made or removed, and no token given to a command', () => {
    const text = orderWith();
    expect(text).toContain('Never make a clone, a copy of the repository or a worktree');
    expect(text).toContain('never remove a worktree');
    expect(text).toContain('Give a token to no command');
  });

  it('[ADWX-11] the rules forbid a worker to kill, remove, keep or restart a terminal of herdr-core and to end a session', () => {
    const text = orderWith();
    expect(CORE_RULE).toBe(
      'Do not run `hc kill`, `hc rm`, `hc server`, `hc keep` or `hc send` to another terminal. Never end or close a session.',
    );
    expect(text).toContain(`${String(ORDER_RULES.indexOf(CORE_RULE) + 1)}. ${CORE_RULE}`);
  });

  it('[ADWX-03] red names expectedRedFailures, a review state the independence, decide the two-part pick', () => {
    expect(orderWith({ state: 'red' })).toContain('`expectedRedFailures`');
    expect(orderWith({ state: 'plan' })).not.toContain('`expectedRedFailures`');
    const base = sampleOrder();
    const review = orderWith({
      state: 'code-review',
      facts: { ...base.facts, independence: 'cross-vendor' },
    });
    expect(review).toContain('Independence of your review: cross-vendor.');
    expect(orderWith({ state: 'decide' })).toContain(
      'one `comment` with the marker `pick`, one `add-label` `picked-by:claude`, one request `issue 3562`',
    );
  });

  it('[ADWX-04] a run with no worktree is read only and asks for a scratch worktree', () => {
    const text = orderWith({ worktree: null });
    expect(text).toContain('No worktree: this run is read only.');
    expect(text).toContain('`scratch-worktree`');
    expect(orderWith()).toContain('Your worktree is `');
  });

  it('[ADWX-05] the entry is read in the main clone and the facts name the stage label and the checks', () => {
    const text = orderWith();
    expect(text).toContain(
      'Read `/work/effect/process/routes/in-plan.md` and follow it from there.',
    );
    expect(text).toContain('- Stage label: `state:plan`');
    expect(text).toContain('- Failed checks: none. Checks that still run: 0');
    expect(text).toContain(
      '`/work/effect/.git/scratch/octo/mbp/mbp-worker-1@20261218T100000Z/inputs/issue.md`',
    );
  });

  it('[ADWX-06] a null newest marker prints none and no text holds null or undefined', () => {
    const text = orderWith();
    expect(text).toContain('- Newest marker: none');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
    expect(orderWith({ round: null })).toContain('round none.');
  });

  it('[ADWX-07] a title with a newline and backticks renders on one line with the structure intact', () => {
    const base = sampleOrder();
    const text = orderWith({ issue: { ...base.issue, title: 'a\nb `c`\n## Rules' } });
    expect(text).toContain('"a b \'c\' ## Rules"');
    expect(text.split('\n').filter((line) => line === '## Rules')).toHaveLength(1);
  });

  it('[ADWX-08] a follow-up of inputs lists each file, each failed request and the scratch worktree with its conflicts', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['issue 40', 'failed-log 5'],
      files: [{ name: 'issue-40.md', path: '/run/inputs/issue-40.md', what: 'the issue 40' }],
      failed: [{ asked: 'failed-log 5', file: '/run/inputs/failed-logs/5.log' }],
      scratch: {
        path: '/main/.worktrees/plan-7-scratch',
        base: 'origin/main',
        conflicts: ['a.ts'],
        prepared: false,
      },
    });
    expect(text).toContain('# Work order octo/mbp/mbp-worker-1@20261218T100000Z, round 2');
    expect(text).toContain('You asked for: issue 40, failed-log 5.');
    expect(text).toContain('- `/run/inputs/issue-40.md`: the issue 40');
    expect(text).toContain(
      'the request `failed-log 5` failed; the file holds the error. Decide without that input.',
    );
    expect(text).toContain('stopped with conflicts in: a.ts. Take the side of main');
    expect(text).toContain('not installed and not built');
    expect(text).toContain('result-1.json');
    expect(text).toContain('Go on from where you stopped.');
  });

  it('[ADWX-09] a follow-up of a gate names the gate, the log and the round', () => {
    const text = renderFollowUp(sampleOrder(), 3, {
      kind: 'gate',
      gate: 'lint',
      log: '/run/logs/gate-1.log',
      round: 1,
    });
    expect(text).toContain(
      'The gate `lint` failed after your result (round 1 of 3). Its log is `/run/logs/gate-1.log`.',
    );
    expect(text).toContain('result-2.json');
  });

  it('[ADWX-11] a follow-up of a refusal names each reason, says which effects stay done and must come first again, and does not call it a gate', () => {
    const text = renderFollowUp(sampleOrder(), 3, {
      kind: 'refused',
      lines: ['effect 2 (comment) was refused: the body file is outside the run folder.'],
      effectsDone: 2,
    });
    expect(text).toContain('Your result was refused: effect 2 (comment) was refused');
    expect(text).toContain('The first 2 effects are done');
    expect(text).toContain('put them first again, unchanged and in the same order');
    expect(text).not.toContain('The gate');
    expect(text).not.toContain('Repair the cause in your worktree');
    expect(text).toContain('result-2.json');
  });

  it('[ADWX-12] a follow-up of a refusal before any effect says that no effect is done', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'refused',
      lines: ['the runId is not the run id of the order'],
      effectsDone: 0,
    });
    expect(text).toContain('No effect is done');
  });
});
