import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { sampleOrder } from '@better-effect/zf-testkit';
import {
  baseText,
  codeOrderLines,
  gateNamesOf,
  ownIssueText,
  reviewFileLines,
} from '../src/code-order-lines.ts';
import { redFlagExits, renderFollowUp } from '../src/follow-up-text.ts';
import { sessionCheckRuleOf } from '../src/session-check-rule.ts';

const WORKTREE = {
  path: '/main/.worktrees/x',
  branch: 'issue-12',
  detached: false,
  baseSha: 'b'.repeat(40),
} as const;
const CONFIG = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');

function linesOf(patch: Parameters<typeof sampleOrder>[0]): string {
  return codeOrderLines(sampleOrder({ worktree: WORKTREE, ...patch })).join('\n');
}

describe('the lines of a code order: unit tests generated from this BDD description: Given a work order of a state, When its answer part is made, Then a red order asks for one wrong implementation per case (COL-01), a red and a green order say where a run request runs and ask for typecheck and lint before the change (COL-01, COL-02), an order with the session check drops that last line and an order of another state or with no worktree has no line (COL-03), an order that may review shows the exact keys of the review file (COL-04), the gate names are those of the config (COL-05), and the notes on the own issue and on the Base line fit the state (COL-06), and a failure of red-proof names the exit of a forgotten flag while another gate does not (COL-07), and that exit takes the head of the director as the base (COL-08), and a passing review refinement gets a same-head retry with explicit false while preserving its proof (COL-09)', () => {
  it('[COL-01] a red order holds the case rule, the place of a run and the static check, and the PR body line only with a PR (valid)', () => {
    const red = linesOf({ state: 'red', pull: null });
    expect(red).toContain('`<case id>: rejects <wrong implementation>`');
    expect(red).toContain('with your edits that nobody committed');
    expect(red).toContain('`typecheck` and `lint` for each project that you edited');
    expect(red).not.toContain('`edit-pr-body`');
    const pull = { number: 7, branch: 'issue-12', headSha: 'c'.repeat(40), draft: true };
    expect(linesOf({ state: 'red', pull })).toContain('`edit-pr-body`');
  });

  it('[COL-02] a green order has the place of a run and the static check, and no case rule (valid)', () => {
    const green = linesOf({ state: 'green' });
    expect(green).toContain('no `at`, no `base` and no `patch`');
    expect(green).toContain('`typecheck`');
    expect(green).not.toContain('rejects');
  });

  it('[COL-03] the session check replaces the static check line, and a review or an order with no worktree has no line (invalid)', () => {
    const rule = sessionCheckRuleOf(['node', 'check.js'], '/main');
    const rules = [rule];
    expect(linesOf({ state: 'green', rules })).not.toContain('end one turn with `needs-input`');
    expect(linesOf({ state: 'code-review' })).toBe('');
    expect(linesOf({ state: 'red', worktree: null })).toBe('');
  });

  it('[COL-04] the review file line holds the four keys and the head of the PR, and an order with no review effect has no line (valid, invalid)', () => {
    const [line = ''] = reviewFileLines(
      sampleOrder({ state: 'code-review', allowedEffects: ['comment', 'review'], pull: null }),
    );
    expect(line).toContain('"commit_id":"<the head sha of the PR>"');
    expect(line).toContain('"event":"COMMENT"');
    expect(line).toContain('"side":"RIGHT"');
    expect(reviewFileLines(sampleOrder({ allowedEffects: ['comment'] }))).toStrictEqual([]);
  });

  it('[COL-05] the gate names of red and green are the ones of the config, and another state has none (valid, invalid)', () => {
    const config: unknown = JSON.parse(readFileSync(CONFIG, 'utf8'));
    const gates = isRecord(config) && isRecord(config['localGates']) ? config['localGates'] : {};
    for (const state of ['red', 'green'] as const) {
      expect(gateNamesOf(state)?.split(', ')).toStrictEqual(gates[state]);
    }
    expect(gateNamesOf('plan')).toBeUndefined();
  });

  it('[COL-06] a plan order gets the Base note, and a decide order gets no request for its own issue (valid, exceptional)', () => {
    expect(baseText(sampleOrder({ state: 'plan' }))).toContain('`Base:` line');
    expect(baseText(sampleOrder({ state: 'plan-review' }))).toBe('');
    expect(ownIssueText(sampleOrder({ state: 'green' }))).toContain('reads its inputs');
    expect(ownIssueText(sampleOrder({ state: 'decide' }))).toBe('');
  });
  it('[COL-07] the follow-up of red-proof says to send the same change with the flag, and another gate has no such line (valid, invalid)', () => {
    expect(redFlagExits('red-proof').join('')).toContain('`"expectedRedFailures": true`');
    expect(redFlagExits('red-lint-types')).toStrictEqual([]);
  });

  it('[COL-08] the follow-up of red-proof names the head of the director as the base of the same change, and no old base (valid, invalid)', () => {
    const text = redFlagExits('red-proof').join('');
    expect(text).toContain('set `base` to the head that the director named');
    expect(text).not.toContain('old `base`');
  });

  it('[COL-09] a passing review refinement gets a same-head retry with explicit false while preserving its proof (valid, exceptional)', () => {
    const head = 'd'.repeat(40);
    const text = renderFollowUp(sampleOrder({ state: 'red', worktree: WORKTREE }), 2, {
      kind: 'gate',
      gate: 'red-proof',
      round: 1,
      head,
      effectsDone: 0,
      findings: [
        {
          what: 'the changed specs pass or failed only in old cases',
          logs: ['/run/logs/red-proof.log'],
          exit: undefined,
        },
      ],
    });
    const falseCorrection = text
      .split('\n')
      .filter((line) => line.includes('"expectedRedFailures": false'));
    expect(falseCorrection).toStrictEqual([
      'When a review edit strengthens an existing `[regression]` case, the plan expects the repair to pass, and every changed spec passes: when the only problem is that `expectedRedFailures` was `true`, edit no file, and send the same result again with `"expectedRedFailures": false`. Keep the same `message`, set `base` to the head that the director named, and send no `patch`. Keep the assertion and evidence against the wrong implementation; an old case that fails still counts as a failure. This correction is exempt from the general rule below about a result with no new change.',
    ]);
    expect(text).toContain(
      `The director committed your change. The head of the worktree is now \`${head}\``,
    );
    expect(text).toContain(
      '- the changed specs pass or failed only in old cases. Logs: `/run/logs/red-proof.log`.',
    );
  });
});
