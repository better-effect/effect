import { describe, expect, it } from '@rstest/core';
import {
  GATES_RULE,
  READ_ONLY_FIRST_RULE,
  READ_TEST_RULE,
  REVIEW_FIRST_RULE,
  REVIEW_TEST_RULE,
  WRITE_FIRST_RULE,
  orderKindOf,
  orderRulesOf,
} from '../src/order-rules.ts';

const WORKTREE = '/main/.worktrees/x';
const PUSH = 'push';
const COMMENT = 'comment';
const COMMIT =
  'Never commit or execute a command. The director applies the patch, commits with hooks and reports test results.';

describe('the rules of a work order by kind: unit tests generated from this BDD description: Given a work order that writes, reviews or only reads, When its rules are built, Then a write order keeps the commit rule and the gate rule (ORK-01), a review order works in a detached worktree and commits nothing (ORK-02), a read order works with no worktree and runs a test only in a scratch worktree (ORK-03), and neither of them speaks of a push except to say that push is not an effect of the state (ORK-02, ORK-03), and the kind follows the worktree and the push effect (ORK-04)', () => {
  it('[ORK-01] a write order keeps the commit rule, the worktree rule and the gate rule (valid)', () => {
    const rules = orderRulesOf(WORKTREE, [], 'write');
    expect(rules[0]).toBe(WRITE_FIRST_RULE);
    expect(rules).toContain(COMMIT);
    expect(rules).toContain(GATES_RULE);
    expect(rules.join('\n')).toContain('Do not push.');
    expect(rules.join('\n')).toContain('to open a PR or to push:');
  });

  it('[ORK-02] a review order says that nothing in its detached worktree is pushed, has no commit rule and runs no gate (valid, invalid)', () => {
    const rules = orderRulesOf(WORKTREE, [], 'review');
    expect(rules[0]).toBe(REVIEW_FIRST_RULE);
    expect(rules).not.toContain(COMMIT);
    expect(rules).toContain(REVIEW_TEST_RULE);
    expect(rules).not.toContain(GATES_RULE);
    expect(rules.join('\n')).not.toContain('Do not push');
    expect(rules.join('\n')).not.toContain('or to push');
    expect(rules.join('\n')).toContain('Push is not an effect of this state.');
  });

  it('[ORK-05] the last rule of every kind says to check result.json.tmp with check-result before the rename, and the rename comes after the check (valid)', () => {
    for (const kind of ['write', 'review', 'read'] as const) {
      const rules = orderRulesOf(kind === 'read' ? null : WORKTREE, [], kind);
      const last = rules.at(-1) ?? '';
      expect(last).toContain('`pnpm check-result <path of result.json.tmp>`');
      expect(last.indexOf('check-result')).toBeLessThan(last.indexOf('rename it to `result.json`'));
      expect(last).toContain('no network');
    }
  });

  it('[ORK-03] a read order changes no file, has no commit rule and runs a test only in a scratch worktree (valid)', () => {
    const rules = orderRulesOf(null, [], 'read');
    expect(rules[0]).toBe(READ_ONLY_FIRST_RULE);
    expect(rules).not.toContain(COMMIT);
    expect(rules).toContain(READ_TEST_RULE);
    expect(orderRulesOf(null, [])).toStrictEqual(rules);
    expect(rules.join('\n')).not.toContain('Do not push');
    expect(rules.join('\n')).not.toContain('or to push');
    expect(rules.join('\n')).toContain('Push is not an effect of this state.');
  });

  it('[ORK-04] the kind is read with no worktree, write with a push effect and review otherwise (valid, exceptional)', () => {
    expect(orderKindOf({ worktree: null, allowedEffects: [PUSH] })).toBe('read');
    expect(orderKindOf({ worktree: {}, allowedEffects: [PUSH, COMMENT] })).toBe('write');
    expect(orderKindOf({ worktree: {}, allowedEffects: [COMMENT] })).toBe('review');
    expect(orderKindOf({ worktree: {}, allowedEffects: [] })).toBe('review');
  });
});
