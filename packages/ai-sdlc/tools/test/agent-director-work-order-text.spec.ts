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
  it('[ADWX-13] the answer part names the marker keys of the state, the relative body file and one example comment effect', () => {
    const lines = orderWith({ state: 'plan' }).split('\n');
    expect(lines).toContain(
      '- A `comment` effect has `on`, `marker` and `bodyFile`. `marker` is a key from this list, never the text of a marker: criterion-reworded, naming-handled, naming-handled-none, needs-a-person, none, plan-files-added, plan-ready, question, settled, verified. The key `none` is for a comment that starts with no marker word.',
    );
    expect(lines).toContain(
      '- `bodyFile` is a path relative to the run folder, for example `bodies/settled.md`. The first line of that file is the text that `ai-sdlc/common-knowledge/tracker/markers.md` gives for the key.',
    );
    expect(lines).toContain(
      '- Example of a comment effect: `{"kind":"comment","on":"issue","marker":"settled","bodyFile":"bodies/settled.md"}`. The file `bodies/settled.md` starts with the line `SETTLED by DL-27: answer-plan-findings` and holds the text of the comment below it.',
    );
  });

  it('[ADWX-14] the marker keys follow the state: a review state lists the verdict keys and no ready key', () => {
    const line = orderWith({ state: 'plan-review' })
      .split('\n')
      .find((each) => each.startsWith('- A `comment` effect has'));
    expect(line).toContain('verdict-approved, verdict-changes-requested');
    expect(line).not.toContain('plan-ready');
  });

  it('[ADWX-15] every state but decide says that a needs-input result holds no effect, and decide says the pick instead', () => {
    const rule =
      '- A `needs-input` result holds no effect: the agent-director refuses it. Keep each effect for the result that you write after the inputs come.';
    expect(orderWith({ state: 'plan' }).split('\n')).toContain(rule);
    expect(orderWith({ state: 'green' }).split('\n')).toContain(rule);
    const decide = orderWith({ state: 'decide' });
    expect(decide.split('\n')).not.toContain(rule);
    expect(decide).toContain('Your first result has the outcome `needs-input` and exactly');
  });

  it('[ADWX-16] a read-only order with the measurement index names the scratch worktree through the index and gives the base check command on the saved body', () => {
    const text = orderWith({
      worktree: null,
      inputs: [
        {
          name: 'measurements.md',
          path: '/run/inputs/measurements.md',
          what: 'The scratch worktree is `/w/scratch`.',
        },
      ],
      runDir: '/run',
    });
    expect(text).toContain(
      'No worktree of your own: this run is read only. Read the code in the main clone',
    );
    expect(text).toContain('`/run/inputs/measurements.md` names the worktree.');
    expect(text.split('\n')).toContain(
      'The agent-director ran the measurements above before it wrote this order. Read these files first. Run a measurement again only after you change the plan text.',
    );
    expect(text).toContain(
      '`NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file /run/inputs/issue.md"`. Never use `--issue`: it calls `gh`.',
    );
  });

  it('[ADWX-17] a read-only order with no measurement index keeps the request for a scratch worktree and has no measurement sentence', () => {
    const text = orderWith({ worktree: null });
    expect(text).toContain('No worktree: this run is read only.');
    expect(text).not.toContain('ran the measurements above');
    expect(text).not.toContain('plan-base-check');
  });

  it('[ADWX-18] rule 2 forbids gh also through a command that calls it', () => {
    expect(ORDER_RULES[1]).toBe(
      'Do not call `gh`, also not through a command that calls it, such as `--issue` of the plan-base check. Do not push. Do not claim, beat, release or post. The agent-director does it from your result file.',
    );
  });
});
