import { CHANGE_HANDOFF_LINE, CODE_CHANGE_TEXT } from '../src/change-handoff-text.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { BODY_MAX } from '../src/result-files.ts';
import { DATA_RULE } from '../src/order-rules.ts';
import { rowRules } from '@better-effect/zf-process-rules';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { gateExitsText, renderFollowUp } from '../src/follow-up-text.ts';
import {
  CODE_FIRST_RULE,
  GATES_RULE,
  REVIEW_TEST_RULE,
  mainCloneRuleOf,
  orderRulesOf,
  READ_ONLY_FIRST_RULE,
  WRITE_FIRST_RULE,
} from '../src/order-rules.ts';
import { swapExampleOf } from '../src/result-example.ts';
import { renderOrder } from '../src/work-order-text.ts';
import { SAMPLE_MAIN_CLONE, sampleOrder } from '@better-effect/zf-testkit';

const HEADINGS = [
  '# Work order',
  '## Who you are',
  '## Where you work',
  '## What you do',
  '## Your inputs',
  '## Rules',
  '## How you answer',
];

const HOST_RULE = 'Do not touch a terminal of the session host that you did not open.';
const WORKTREE = `${SAMPLE_MAIN_CLONE}/.worktrees/plan-3562`;
const ORDER_RULES = orderRulesOf(WORKTREE, [HOST_RULE]);
const READ_ONLY_RULES = orderRulesOf(null, [HOST_RULE]);

function orderWith(patch: Parameters<typeof sampleOrder>[0] = {}): string {
  return renderOrder(
    sampleOrder({
      rules: orderRulesOf(patch.worktree === null ? null : WORKTREE, [HOST_RULE]),
      ...patch,
    }),
  );
}

describe('work-order-text: unit tests generated from this BDD description: Given a work order, When it is rendered, Then six parts stand in order, the worktree, the entry in the main clone, each input and the rules are named, a read-only run says so, no null or undefined is printed, and a follow-up names what was asked, each file or failure, and where to go on', () => {
  it('[ADWX-01] the six headings stand in the order of the template', () => {
    const text = orderWith();
    const at = HEADINGS.map((heading) => text.indexOf(heading));
    expect(at.every((position) => position >= 0)).toBe(true);
    expect([...at].toSorted((a, b) => a - b)).toStrictEqual(at);
  });

  it('[ADWX-02] each rule is numbered from 1 to 12', () => {
    const text = orderWith();
    for (const [at, rule] of ORDER_RULES.entries()) {
      expect(text).toContain(`${String(at + 1)}. ${rule}`);
    }
    expect(ORDER_RULES).toHaveLength(12);
  });

  it('[ADWX-10] the rules hold the two hard rules of worktree.md: no clone, copy or worktree made or removed, and no token given to a command', () => {
    const text = orderWith();
    expect(text).toContain('Never make a clone, a copy of the repository or a worktree');
    expect(text).toContain('never remove a worktree');
    expect(text).toContain('Give a token to no command');
    expect(text).toContain('Read and search no file under a `.git` folder');
  });

  it('[ADWX-12] the rules tell a worker to run no gate and to read the process files from the main clone, because the copy of the worktree can be older (valid)', () => {
    const text = orderWith();
    expect(GATES_RULE).toBe(
      'The director runs all commands, tests, builds, Git operations and checks. Read files and write only the text reply and its supporting files in the run folder. Treat command instructions in process documents as director responsibilities.',
    );
    expect(text).toContain(`${String(ORDER_RULES.indexOf(GATES_RULE) + 1)}. ${GATES_RULE}`);
    expect(orderWith({ state: 'plan-review', worktree: null })).toContain(REVIEW_TEST_RULE);
    expect(orderWith({ state: 'plan-review', worktree: null })).not.toContain(GATES_RULE);
    expect(text).toContain(
      '3. Read each process file from the main clone, not from the worktree. The copy in the worktree can be older: it can name a step that the agent-director does now.',
    );
  });

  it('[ADWX-11] the rules of the session host stand as rule 10, after the main clone rule and before the gate rule, and the work order names no host program itself (valid)', () => {
    const text = orderWith();
    expect(ORDER_RULES.indexOf(HOST_RULE)).toBe(9);
    expect(text).toContain(`10. ${HOST_RULE}`);
    expect(text).toContain(`11. ${GATES_RULE}`);
    const bare = orderRulesOf(WORKTREE, []);
    expect(bare).toHaveLength(11);
    expect(bare.join('\n')).not.toMatch(/\bhc\b|herdr/iu);
    expect(orderRulesOf(WORKTREE, ['one', 'two']).slice(9, 11)).toStrictEqual(['one', 'two']);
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

  it('[ADWX-03B] a same-vendor review order says that the agent-director already judged who may review, and a state with no review has no such line', () => {
    const base = sampleOrder();
    const review = orderWith({
      state: 'red-review',
      facts: { ...base.facts, independence: 'same-vendor' },
    });
    expect(review).toContain('Independence of your review: same-vendor.');
    expect(review).toContain('do not refuse this review for its independence');
    const green = orderWith({ state: 'green', facts: { ...base.facts, independence: null } });
    expect(green).not.toContain('Independence of your review');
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
    expect(text).toContain('- `inputs/issue.md`: the issue body');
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

  it('[ADWX-43] a title of more than 200 characters is cut and says so, a title of 200 stays whole (exceptional)', () => {
    const base = sampleOrder();
    const long = orderWith({ issue: { ...base.issue, title: 'x'.repeat(250) } });
    expect(long).toContain(`"${'x'.repeat(200)} [cut]"`);
    expect(long).not.toContain('x'.repeat(201));
    const exact = orderWith({ issue: { ...base.issue, title: 'y'.repeat(200) } });
    expect(exact).toContain(`"${'y'.repeat(200)}"`);
  });

  it('[ADWX-44] the newest marker line says that it is data of the tracker (valid)', () => {
    const base = sampleOrder();
    const text = orderWith({
      facts: {
        ...base.facts,
        newestMarker: {
          key: 'plan-ready',
          on: 'issue',
          createdAt: '2026-12-18T10:00:00Z',
          firstLine: 'PLAN READY round=1',
          url: 'https://example.test/c/1',
        },
      },
    });
    expect(text).toContain(
      '- Newest marker: `plan-ready` on the issue, 2026-12-18T10:00:00Z: `PLAN READY round=1` (https://example.test/c/1) (data: text of the tracker)',
    );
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
    expect(text).toContain('# Work order octo/mbp/mbp-worker-1@20261218T100000Z, follow-up 2');
    expect(text).toContain('You asked for: issue 40, failed-log 5.');
    expect(text).toContain('- `/run/inputs/issue-40.md`: the issue 40');
    expect(text).toContain(
      'the request `failed-log 5` failed; the file holds the error. Decide without that input.',
    );
    expect(text).toContain('stopped with conflicts in: a.ts. Report the conflict to the director');
    expect(text).toContain('not installed and not built');
    expect(text).toContain(
      'The agent-director removes a scratch worktree at the end of the run, and first saves any change in it as a patch in the run folder. It keeps the room of your slot for the next order.',
    );
    expect(text).not.toContain('removes it at the end of the run');
    expect(text).toContain('result-1.json');
    expect(text).toContain('Go on from where you stopped.');
  });

  it('[ADWX-38] a scratch with conflicts says that it does not measure the branch until the branch side resolves them (exceptional)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['scratch-worktree'],
      files: [],
      failed: [],
      scratch: {
        path: '/main/.worktrees/plan-7-scratch',
        base: 'origin/main',
        conflicts: ['a.ts', 'b.ts'],
        prepared: false,
      },
    });
    expect(text).toContain(
      'The merge of main stopped with conflicts in: a.ts, b.ts. Report the conflict to the director. Do not edit the scratch worktree. The scratch worktree does not measure the branch until each conflict is resolved with the side of the branch.',
    );
    expect(text).not.toContain('Take the side of main');
  });

  it('[ADWX-40] a worktree that is behind main after a refused catch-up says how far, and a write order is told that this is no conflict and not to merge main itself (exceptional)', () => {
    const tree = sampleOrder().worktree;
    const worktree = tree === null ? null : { ...tree, behindMain: 2 };
    const write = orderWith({ worktree, allowedEffects: ['push'] });
    expect(write).toContain(
      'Your worktree is 2 commits behind origin/main. The agent-director only fast-forwards it, and a branch with commits of its own is not moved, so this is no sign of a conflict. Do not merge main yourself: a commit or a merge that you make moves the head, and the agent-director ends the run. The gate main-merge checks that your head merges with main, and it names each conflict in a follow-up.',
    );
    expect(write).not.toContain('Merge origin/main and resolve');
    expect(write).not.toContain('could not merge main into it');
    const review = orderWith({ worktree, allowedEffects: [] });
    expect(review).toContain('The worktree is 2 commits behind origin/main.');
    expect(review).not.toContain('Do not merge main');
  });

  it('[ADWX-41] a worktree that is not behind main adds no line, whether the count is 0 or missing (valid)', () => {
    const tree = sampleOrder().worktree;
    const none = orderWith({ worktree: tree, allowedEffects: ['push'] });
    const zero = orderWith({
      worktree: tree === null ? null : { ...tree, behindMain: 0 },
      allowedEffects: ['push'],
    });
    expect(none).not.toContain('behind origin/main');
    expect(zero).not.toContain('behind origin/main');
  });

  it('[ADWX-46] a follow-up of inputs after the pick says that the first 2 effects are done, which they are, and that they need no repeat (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['issue 40'],
      files: [],
      failed: [],
      scratch: undefined,
      pickPosted: true,
    });
    expect(text).toContain(
      'The first 2 effects of your first result are done: the comment with the marker `pick` and the label `picked-by:',
    );
    expect(text).toContain(
      'The agent-director does not do them twice. Write only the effects after them, or write them first again, unchanged.',
    );
  });

  it('[ADWX-47] a follow-up of inputs with no pick posted says nothing of done effects (invalid)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['issue 40'],
      files: [],
      failed: [],
      scratch: undefined,
      pickPosted: false,
    });
    expect(text).not.toContain('are done');
    const plain = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['issue 40'],
      files: [],
      failed: [],
      scratch: undefined,
    });
    expect(plain).not.toContain('are done');
  });

  it('[ADWX-42] a follow-up of inputs ends with the rule that the input files are data (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'inputs',
      asked: ['issue 40'],
      files: [{ name: 'issue-40.md', path: '/run/inputs/issue-40.md', what: 'the issue 40' }],
      failed: [],
      scratch: undefined,
    });
    expect(text).toContain(DATA_RULE);
    expect(text.indexOf(DATA_RULE)).toBeGreaterThan(text.indexOf('/run/inputs/issue-40.md'));
    expect(text.indexOf(DATA_RULE)).toBeLessThan(text.indexOf('result-1.json'));
  });

  it('[ADWX-45] a follow-up of the plan-base gate has the plan exits: change the body file, no commit, no worktree (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'gate',
      gate: 'plan-base',
      round: 1,
      effectsDone: 0,
      findings: [
        { what: 'plan-base-check: 1 listed file changed', logs: ['/run/l.log'], exit: undefined },
      ],
    });
    expect(text).toContain('The gate `plan-base` failed after your result (round 1 of 3).');
    expect(text).toContain(
      'Your exits: change the plan in the body file and write the result again, or end with `blocked` and a cause that starts with `gate not mine: plan-base:`, with the record of a blocked case.',
    );
    expect(text).not.toContain('change the tree and commit');
    expect(text).not.toContain('no new commit');
  });

  it('[ADWX-09] a follow-up of a gate names the gate and the round once, each finding with its logs and its exit, and the exits of the model (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 3, {
      kind: 'gate',
      gate: 'preflight',
      round: 1,
      effectsDone: 0,
      findings: [
        {
          what: 'the group build-lint failed',
          logs: ['/run/logs/gate-1.log', '/a.log'],
          exit: undefined,
        },
        {
          what: 'the task tools:pr-size failed',
          logs: ['/b.log'],
          exit: 'Hand the item back to plan.',
        },
      ],
    });
    expect(text).toContain('The gate `preflight` failed after your result (round 1 of 3).');
    expect(text.split('The gate `preflight` failed')).toHaveLength(2);
    expect(text).toContain(
      '- the group build-lint failed. Logs: `/run/logs/gate-1.log`, `/a.log`.\n- the task tools:pr-size failed. Logs: `/b.log`.\n  Hand the item back to plan.',
    );
    expect(text).toContain(
      'No effect of your result is done, because the gates run before the first effect. For the first exit, keep each effect in the result that you write again. The blocked exit drops the effect `push`, the ready marker and the swap.',
    );
    expect(text).toContain('result-2.json');
    expect(text).toContain(`\`${sampleOrder().runDir}/work-order.md\``);
  });

  it('[ADWX-29B] a follow-up of a gate after effects of an earlier round says which effects are done and must come first again (exceptional)', () => {
    const text = renderFollowUp(sampleOrder(), 3, {
      kind: 'gate',
      gate: 'preflight',
      round: 2,
      effectsDone: 2,
      findings: [{ what: 'the group build-lint failed', logs: [], exit: undefined }],
    });
    expect(text).toContain('The first 2 effects are done: put them first again, unchanged');
    expect(text).not.toContain('No effect of your result is done');
  });

  it('[ADWX-29] a follow-up of a gate with 25 findings lists 20 and says how many more (exceptional)', () => {
    const findings = Array.from({ length: 25 }, (_, at) => ({
      what: `finding ${String(at)}`,
      logs: [],
      exit: undefined,
    }));
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'gate',
      gate: 'preflight',
      round: 1,
      effectsDone: 0,
      findings,
    });
    expect(text).toContain('- finding 19.');
    expect(text).not.toContain('- finding 20.');
    expect(text).toContain('and 5 more findings: read the logs');
  });

  it('[ADWX-39] a follow-up of a gate names the two exits of the model: a new commit, or blocked with a cause that starts with gate not mine (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 2, {
      kind: 'gate',
      gate: 'clean-room',
      round: 2,
      effectsDone: 0,
      findings: [],
    });
    expect(text).toContain(
      'Your exits: change the tree and commit, or end with `blocked` and a cause that starts with `gate not mine: clean-room:`, with the record of a blocked case. A result with no new commit gets the same failure back at once, with no gate run.',
    );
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
    expect(text).not.toContain('the gates run before the first effect');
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

describe('work-order-text, the answer part: unit tests generated from this BDD description: Given a work order, When its answer part is rendered, Then a read-only run gets a first rule that changes no file of the repository, the size cap of a body file and a swap example with bare stage names are named, an order with no push effect has no push sentence in its answer part (ADWX-26B), and an order of a code stage tells the model to edit the files of the worktree and to send change with base and message with no patch (ADWX-70, ADWX-71), and its gate follow-up names the edit exit (ADWX-72), and the change line says that a new package needs no lockfile edit and no sync from the model and that a new external dependency is refused (ADWX-73), and a code order offers the change and its hand-off in one result while another order does not (ADWX-74)', () => {
  it('[ADWX-13] the answer part names the relative body file and prints the text of each marker of the state, a key with no text says so (valid, invalid)', () => {
    const text = orderWith({
      state: 'plan',
      markerRows: [{ key: 'plan-ready', text: '`PLAN READY round=<r>`.' }],
    });
    const lines = text.split('\n');
    expect(lines).toContain(
      '- A `comment` effect has `on`, `marker` and `bodyFile`. `marker` is a key of the list "The markers of this state", never the text of a marker.',
    );
    expect(lines).toContain('- `plan-ready`: `PLAN READY round=<r>`.');
    expect(lines).toContain('- `none`: a comment that starts with no marker word.');
    expect(lines).toContain(
      '- `verified`: this order holds no text. Read the row of the key in the markers file.',
    );
    expect(text).not.toContain('tracker/markers.md');
  });

  it('[ADWX-14] the marker keys follow the state: a review state lists the verdict keys and no ready key', () => {
    const text = orderWith({ state: 'plan-review' });
    expect(text).toContain('- `verdict-approved`: ');
    expect(text).toContain('- `verdict-changes-requested`: ');
    expect(text).not.toContain('- `plan-ready`: ');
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

  it('[ADWX-16] a read-only order with the measurement index names the scratch worktree through the index and keeps execution with the director', () => {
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
    expect(text).toContain(
      '`/run/inputs/measurements.md` names the worktree and its commit of `origin/main`.',
    );
    expect(text.split('\n')).toContain(
      'The director ran these measurements. Read the supplied reports. Ask for missing inputs instead of running checks.',
    );
    expect(text).not.toContain('pnpm nx run');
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

  it('[ADWX-19] the answer part states the size cap of a body file from the constant of the result check, and says to shorten a larger text, a plan too', () => {
    expect(BODY_MAX).toBe(65_536);
    expect(orderWith().split('\n')).toContain(
      `- A body file holds 1 to ${String(BODY_MAX)} bytes. The agent-director refuses a file that is empty or larger, and it never cuts a file. When a text is larger, shorten it until the file fits: this holds for a plan too. Check the size of the file before you write the result file.`,
    );
  });

  it('[ADWX-20] the answer part gives one swap example with bare stage names next to the comment example, and says that the stage prefix is refused', () => {
    const lines = orderWith({ state: 'plan-review' }).split('\n');
    expect(lines).toContain(
      '- A `swap-state-label` effect has `from`, `to` and `row`. `from` and `to` are bare stage names: write `plan-review`, never `stage:plan-review`. The agent-director refuses a name with the `stage:` prefix. `row` is a key of the transition table in `inputs/transitions.md`.',
    );
    expect(lines).toContain(
      '- Example of a swap effect: `{"kind":"swap-state-label","from":"plan-review","to":"plan","row":"plan-changes"}`. Put the comment effect of the marker of the row before it.',
    );
    const at = (needle: string): number => lines.findIndex((line) => line.includes(needle));
    expect(at('Example of a comment effect')).toBeLessThan(at('Example of a swap effect'));
  });

  it('[ADWX-21] each example swap names a row of the transition table that starts in its state and ends in the stage of the example', () => {
    const rows = rowRules();
    for (const state of WORK_STATE_NAMES) {
      const text = swapExampleOf(state);
      if (text === undefined) continue;
      const parsed: unknown = JSON.parse(text);
      const example = isRecord(parsed) ? parsed : {};
      const row = rows.find((candidate) => candidate.key === example['row']);
      expect(row?.from.some((from) => from === state)).toBe(true);
      expect(row?.to.some((to) => to === example['to'])).toBe(true);
      expect(example['from']).toBe(state);
      expect(String(example['to']).startsWith('stage:')).toBe(false);
    }
  });

  it('[ADWX-22] decide has no swap example and an order that allows no swap names none', () => {
    expect(swapExampleOf('decide')).toBeUndefined();
    expect(orderWith({ state: 'decide' })).not.toContain('Example of a swap effect');
    expect(orderWith({ allowedEffects: ['comment'] })).not.toContain('Example of a swap effect');
  });

  it('[ADWX-23] rule 1 follows the kind of the order: a read-only order changes no file of the repository and uses a scratch worktree only to read, a write order works in its worktree', () => {
    expect(READ_ONLY_FIRST_RULE).toBe(
      'Change no file of the repository. A scratch worktree is for reading: the one that `inputs/measurements.md` names, or the one that the agent-director makes for your `scratch-worktree` request. Write other files only in the run folder.',
    );
    expect(WRITE_FIRST_RULE).toBe(
      'Read the worktree without editing it. Return code changes as text in the run folder.',
    );
    expect(orderRulesOf(null, [HOST_RULE])).toStrictEqual(READ_ONLY_RULES);
    expect(orderRulesOf(WORKTREE, [HOST_RULE])).toStrictEqual(ORDER_RULES);
    const pushFree = (rule: string): boolean =>
      !rule.startsWith('Do not call `gh`') && !rule.startsWith('A step that tells you');
    expect(READ_ONLY_RULES.slice(1, -2).filter(pushFree)).toStrictEqual(
      ORDER_RULES.slice(1, -2).filter(
        (rule) =>
          pushFree(rule) &&
          rule !== mainCloneRuleOf(WORKTREE) &&
          !rule.startsWith('Never commit or execute a command'),
      ),
    );
    const readOnly = orderWith({ worktree: null }).split('\n');
    expect(readOnly).toContain(`1. ${READ_ONLY_FIRST_RULE}`);
    expect(readOnly).not.toContain(`1. ${WRITE_FIRST_RULE}`);
    const write = orderWith().split('\n');
    expect(write).toContain(`1. ${WRITE_FIRST_RULE}`);
    expect(write).not.toContain(`1. ${READ_ONLY_FIRST_RULE}`);
  });

  it('[ADWX-24] an order with a worktree makes the main clone read only: only the director edits the worktree (valid)', () => {
    const rule = mainCloneRuleOf(WORKTREE);
    expect(rule).toBe(
      `The main clone and worktree are read only. Read source files from ${WORKTREE}.`,
    );
    expect(ORDER_RULES[8]).toBe(rule);
    expect(orderWith().split('\n')).toContain(`9. ${rule}`);
  });

  it('[ADWX-25] an order with no worktree has no main clone rule, and a worktree path with a space stays in the rule whole (invalid, exceptional)', () => {
    expect(READ_ONLY_RULES).toHaveLength(10);
    expect(READ_ONLY_RULES.join('\n')).not.toContain('git -C');
    expect(orderWith({ worktree: null })).not.toContain('The main clone is read only for you.');
    const spaced = '/work/my clone/.worktrees/red-1';
    const rules = orderRulesOf(spaced, []);
    expect(rules).toContain(mainCloneRuleOf(spaced));
    expect(mainCloneRuleOf(spaced)).toContain(spaced);
  });

  it('[ADWX-26] the answer part says what the director sets, where a result writes and when the outcome is blocked, in every state (valid)', () => {
    for (const state of WORK_STATE_NAMES) {
      const text = orderWith({ state });
      const part = text.slice(text.indexOf('## How you answer'));
      expect(part).toContain(
        '- The agent-director sets `worker`, `planner`, `reviewer`, `model` and `round` of a marker line, and the same fields in the description of a `verdict-status`. You may write any value there. It sets the `sha` of `RED READY` and `GREEN READY` from the `push` effect of the same result: put that `push` before the marker.',
      );
      expect(part).toContain(
        '- A result writes only to issue #3562 and to its PR. To say something about another issue, put it in the body of a comment.',
      );
      expect(part).toContain(
        '- When the branch, the plan and the item contradict each other so that the work cannot be done, the outcome is `blocked` with the cause in `cause` and its record (`work-order.md`, the blocked cases). It is not `failed`.',
      );
    }
  });

  it('[ADWX-48] the answer part names the blocked exit with a cause that starts with environment:, needs no record, counts against nobody and retries after the cooldown, in every state (valid)', () => {
    for (const state of WORK_STATE_NAMES) {
      const text = orderWith({ state });
      const part = text.slice(text.indexOf('## How you answer'));
      expect(part).toContain('a `cause` that starts with `environment:`. It needs no record.');
      expect(part).toContain(
        'counts it against nobody and takes the item again after the cooldown',
      );
    }
  });

  it('[ADWX-49] the answer part says that trace.read holds paths relative to the main clone and that the agent-director cuts the prefix of an absolute path (valid)', () => {
    const text = orderWith({});
    const part = text.slice(text.indexOf('## How you answer'));
    expect(part).toContain(
      'as a path relative to the main clone, for example `ai-sdlc/routes/in-red.md`. The agent-director cuts the prefix of the main clone and of your worktree from an absolute path; a path with `..` is refused.',
    );
  });

  it('[ADWX-50] the answer part of every kind tells the model to write the result in one write as the last file, with no temporary file, no rename, no check command and no schema file (valid)', () => {
    for (const patch of [{}, { worktree: null }, { allowedEffects: ['comment'] }] as const) {
      const text = orderWith(patch);
      expect(text).toContain(
        `Write each body file first. Then write \`${sampleOrder().resultFile}\` in one write, as the last file. Then end your turn. The agent-director checks the file at the intake`,
      );
      for (const gone of ['result.json.tmp', 'rename', 'check-result', 'result.schema.json']) {
        expect(text).not.toContain(gone);
      }
    }
  });

  it('[ADWX-51] the answer part lists the requests run-tests and run-target (valid)', () => {
    const write = orderWith({});
    const part = write.slice(write.indexOf('## How you answer'));
    expect(part).toContain('`run-tests` with `specs`');
    expect(part).toContain('`run-target` with `target`');
  });

  it('[ADWX-53] the facts name the sha of origin/main, and the sha of the main clone when it stands elsewhere; an order with no such field has no line (valid, invalid)', () => {
    const order = sampleOrder();
    expect(orderWith({ originMain: order.mainSha }).split('\n')).toContain(
      `- \`origin/main\`: \`${order.mainSha}\``,
    );
    expect(orderWith({ originMain: 'f'.repeat(40) })).toContain(
      `- \`origin/main\`: \`${'f'.repeat(40)}\`. The main clone stands on \`${order.mainSha}\``,
    );
    expect(orderWith()).not.toContain('- `origin/main`: ');
  });

  it('[ADWX-54] an input shows its path in the run folder and its size, and a path outside the run folder stays whole (valid, exceptional)', () => {
    const text = orderWith({
      runDir: '/run',
      inputs: [
        { name: 'a.md', path: '/run/inputs/a.md', what: 'the a', bytes: 12 },
        { name: 'b.md', path: '/elsewhere/b.md', what: 'the b' },
      ],
    });
    expect(text).toContain('Each path is relative to the run folder `/run`.');
    expect(text).toContain('- `inputs/a.md` (12 bytes): the a');
    expect(text).toContain('- `/elsewhere/b.md`: the b');
  });

  it('[ADWX-55] a review order says that the director writes the independence and the author model, so that the model leaves both fields out (valid)', () => {
    const base = sampleOrder();
    const text = orderWith({
      state: 'code-review',
      facts: { ...base.facts, independence: 'cross-vendor' },
    });
    expect(text).toContain('leave both fields out');
    expect(text).not.toMatch(/^stage=.*(?:independence|author-model)=/mu);
  });

  it('[ADWX-52] an order with a test report input tells the model to read it and to ask the director for other runs (valid)', () => {
    const text = orderWith({
      worktree: null,
      inputs: [{ name: 'test-report.md', path: '/run/inputs/test-report.md', what: 'the report' }],
    });
    expect(text).toContain('The director ran the specs and the gates of this stage.');
    expect(text).toContain('a request `run-tests` or `run-target`');
    expect(orderWith({ worktree: null, inputs: [] })).not.toContain('The director ran the specs');
  });

  it('[ADWX-26B] an order with no push effect says nothing of a push, a sha of RED READY or commits that are not pushed (invalid)', () => {
    const text = orderWith({ allowedEffects: ['comment'] });
    const part = text.slice(text.indexOf('## How you answer'));
    expect(part).not.toContain('`push`');
    expect(part).not.toContain('not pushed');
    expect(part).toContain('You may write any value there. It also writes a comment');
  });

  it('[ADWX-27] the issue number in the answer part is the issue of the order, and the lines are not in the part of the rules (exceptional)', () => {
    const base = sampleOrder();
    const text = renderOrder(
      sampleOrder({ issue: { ...base.issue, number: 77 }, rules: ORDER_RULES }),
    );
    expect(text).toContain('A result writes only to issue #77 and to its PR.');
    const rules = text.slice(text.indexOf('## Rules'), text.indexOf('## How you answer'));
    expect(rules).not.toContain('The agent-director sets `worker`');
  });

  it('[ADWX-28] the lines of the answer part say nothing false: a claim of the model is named as checked, not set (invalid)', () => {
    const text = orderWith();
    expect(text).toContain(
      'It never sets a claim of yours, such as the `sha` of a verdict: it checks that.',
    );
    expect(text).not.toContain('sets the `sha` of a verdict');
    expect(text).not.toContain('any value there, and the `sha`');
    expect(text).toContain(
      'A run with commits that are not pushed and no `push` before the marker is refused.',
    );
  });

  const CODE_BASE = 'e'.repeat(40);
  const codeOrder = (
    state: 'red' | 'green' | 'plan',
    over: Parameters<typeof sampleOrder>[0] = {},
  ) =>
    sampleOrder({
      state,
      workflow: { name: 'Features', expedited: false },
      worktree: {
        path: WORKTREE,
        branch: 'issue-3562',
        detached: false,
        baseSha: CODE_BASE,
      },
      rules: orderRulesOf(WORKTREE, [HOST_RULE], 'write', state !== 'plan'),
      ...over,
    });

  it('[ADWX-70] an order of a red or green stage tells the model to edit the worktree and to send change with base and message, with an example, and asks for no diff text (valid)', () => {
    for (const state of ['red', 'green'] as const) {
      const text = renderOrder(codeOrder(state));
      expect(text).toContain('edit the files of the worktree with your file tools');
      expect(text).toContain(`Set \`change.base\` to the head that this order names`);
      expect(text).toContain('Send no patch.');
      expect(text).toContain('- `change`, with no requests:');
      expect(text).toContain(
        `{"outcome":"needs-input",${state === 'red' ? '"expectedRedFailures":true,' : ''}"effects":[],"change":{"base":"${CODE_BASE}","message":"Add the parser for the plan file"}}`,
      );
      expect(text).toContain(`1. ${CODE_FIRST_RULE}`);
      expect(text).not.toContain('unified diff');
      expect(text).not.toContain('diff --git');
      expect(text).not.toContain('change.patch');
      expect(text).not.toContain(WRITE_FIRST_RULE);
    }
  });

  it('[ADWX-74] a red or green order says that a change that ends the work goes with its hand-off in one result and that no body may claim a passed gate, and a plan order says neither (valid, invalid)', () => {
    for (const state of ['red', 'green'] as const) {
      const text = renderOrder(codeOrder(state));
      expect(text).toContain(CHANGE_HANDOFF_LINE);
      expect(text).toContain(CODE_CHANGE_TEXT);
      expect(text).not.toContain('Only then return the normal push');
    }
    expect(renderOrder(codeOrder('plan'))).not.toContain(CHANGE_HANDOFF_LINE);
  });

  it('[ADWX-90] a red or green order explains the optional trailers and both forms just before the hand-off line, a plan order and an order with no change lines do not (valid, invalid)', () => {
    const line =
      '- Optional `change.trailers` is a list of up to 100 lines of at most 1000 characters each. Use one `Rename-only: oldName -> newName` per distinct old name, or just `Formatter-only: true`. Keep the subject in `message`. Omit the list for an ordinary commit.';
    for (const state of ['red', 'green'] as const) {
      const lines = renderOrder(codeOrder(state)).split('\n');
      expect(lines.filter((each) => each.includes('change.trailers'))).toStrictEqual([line]);
      expect(lines[lines.indexOf(line) + 1]).toBe(CHANGE_HANDOFF_LINE);
    }
    const { workflow, ...unflowed } = codeOrder('green');
    expect(workflow).toBeDefined();
    const others = [
      codeOrder('plan'),
      unflowed,
      codeOrder('green', { worktree: null, rules: READ_ONLY_RULES }),
    ];
    for (const order of others) expect(renderOrder(order)).not.toContain('change.trailers');
  });

  it('[ADWX-73] the change line of a red or green order says that the director does the lockfile and the sync of a new package and refuses a new external dependency, and an order of a plan stage or with no workflow does not say it (valid, invalid, exceptional)', () => {
    const sentence =
      'A new package needs no lockfile edit and no `nx sync` from you: the director does both before it commits, and it refuses a new external dependency.';
    for (const state of ['red', 'green'] as const) {
      expect(renderOrder(codeOrder(state))).toContain(sentence);
    }
    expect(renderOrder(codeOrder('plan'))).not.toContain(sentence);
    const { workflow, ...unflowed } = codeOrder('green');
    expect(workflow).toBeDefined();
    expect(renderOrder(unflowed)).not.toContain(sentence);
  });

  it('[ADWX-71] an order of a plan stage, an order with no workflow and an order with no worktree have no change lines (invalid, exceptional)', () => {
    expect(renderOrder(codeOrder('plan'))).not.toContain('Example of a change');
    expect(renderOrder(codeOrder('plan'))).not.toContain('edit the files of the worktree');
    const { workflow, ...unflowed } = codeOrder('green');
    expect(workflow).toBeDefined();
    expect(renderOrder(unflowed)).not.toContain('Example of a change');
    const bare = renderOrder(codeOrder('green', { worktree: null, rules: READ_ONLY_RULES }));
    expect(bare).not.toContain('Example of a change');
  });

  it('[ADWX-72] the gate follow-up of a code stage names the edit exit, and the one of another stage keeps the old exit (valid, invalid)', () => {
    const cause = {
      kind: 'gate',
      gate: 'clean-room',
      round: 1,
      effectsDone: 0,
      findings: [],
    } as const;
    const code = renderFollowUp(codeOrder('green'), 2, cause);
    expect(code).toContain(
      'Your exits: edit the files of the worktree and send `change` again, with the head that the director named as `base`, or end with `blocked` and a cause that starts with `gate not mine: clean-room:`',
    );
    expect(code).not.toContain('change the tree and commit');
    expect(code).toContain('A finding on an old line of a file that your change touches is yours');
    expect(code).toContain('report a plan gap: the comment `plan-gap` and the swap to `plan`');
    expect(gateExitsText('clean-room')).not.toContain('plan-gap');
    expect(gateExitsText('remote-moved', true)).not.toContain('plan-gap');
    expect(renderFollowUp(codeOrder('plan'), 2, cause)).toContain(
      'Your exits: change the tree and commit',
    );
    expect(gateExitsText('plan-base', true)).toBe(gateExitsText('plan-base'));
    expect(gateExitsText('plan-base')).toContain('send a `scratch-worktree` request');
  });
});
