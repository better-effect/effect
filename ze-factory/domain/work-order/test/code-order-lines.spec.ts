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
  reviewRoundLines,
} from '../src/code-order-lines.ts';
import { redFlagExits } from '../src/follow-up-text.ts';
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

describe('the lines of a code order: unit tests generated from this BDD description: Given a work order of a state, When its answer part is made, Then a red order asks for one wrong implementation per case (COL-01), a red and a green order say where a run request runs and ask for typecheck and lint before the change (COL-01, COL-02), an order with the session check drops that last line and an order of another state or with no worktree has no line (COL-03), an order that may review shows the exact keys of the review file (COL-04), the gate names are those of the config (COL-05), and the notes on the own issue and on the Base line fit the state (COL-06), a failure of red-proof names the exit of a forgotten flag while another gate does not (COL-07), a red and a green order ask for a rename by hand (COL-08), and a review of a later round asks to check each open finding again (COL-09)', () => {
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

  it('[COL-08] a red and a green order ask for a rename by hand, and a review order does not (valid, invalid)', () => {
    for (const state of ['red', 'green'] as const) {
      expect(linesOf({ state })).toContain('Rename by hand in each file that the plan lists.');
    }
    expect(linesOf({ state: 'red-review' })).not.toContain('Rename by hand');
  });

  it('[COL-09] a review of a later round has the line of the open findings, and a first round, no round and a write order have none (valid, invalid, exceptional)', () => {
    for (const state of ['plan-review', 'red-review', 'code-review'] as const) {
      expect(reviewRoundLines(sampleOrder({ state, round: 2 }))).toStrictEqual([
        '- Check each open finding of the last round on this head before you repeat it.',
      ]);
      expect(reviewRoundLines(sampleOrder({ state, round: 1 }))).toStrictEqual([]);
      expect(reviewRoundLines(sampleOrder({ state, round: null }))).toStrictEqual([]);
    }
    expect(reviewRoundLines(sampleOrder({ state: 'green', round: 3 }))).toStrictEqual([]);
  });
});
