import { describe, expect, it } from '@rstest/core';
import { sessionCheckOfText } from '@better-effect/zf-model';
import { orderRulesOf } from '../src/order-rules.ts';
import { sessionCheckRuleFor, sessionCheckRuleOf } from '../src/session-check-rule.ts';

const TREE = '/main/.worktrees/x';
const COMMAND = ['node', '{mainClone}/check/main.ts'];
const RULE = sessionCheckRuleOf(COMMAND, '/main');

describe('session check rule of a work order: unit tests generated from this BDD description: Given a work order and the main clone, When its rules are built, Then a write order of a code stage with the door open gets one more rule (SCO-01), a closed door, another stage, a review and a read order keep their rules (SCO-02), each request that the rule shows is one that the director accepts (SCO-03), and a main clone path with a space or a shell sign, or a config with no command, gets no command (SCO-04), and the order asks for the rule only with a command in the config and a tree that is no scratch worktree (SCO-05)', () => {
  it('[SCO-01] a write order of a code stage gets the rule once, before the result rule (valid)', () => {
    const rules = orderRulesOf(TREE, [], 'write', true, RULE);
    const plain = orderRulesOf(TREE, [], 'write', true);
    expect(rules).toHaveLength(plain.length + 1);
    expect(rules.at(-2)).toBe(RULE);
    expect(rules.filter((rule) => rule !== RULE)).toStrictEqual(plain);
  });

  it('[SCO-02] a closed door, another stage, a review and a read order get no rule (invalid)', () => {
    for (const rules of [
      orderRulesOf(TREE, [], 'write', true),
      orderRulesOf(TREE, [], 'write', false, RULE),
      orderRulesOf(TREE, [], 'review', true, RULE),
      orderRulesOf(null, [], 'read', true, RULE),
    ]) {
      expect(rules.join('\n')).not.toContain('session check');
    }
  });

  it('[SCO-03] each example request of the rule is accepted, and the rule says that a pass is no proof (valid)', () => {
    const rule = RULE;
    const shown = [...rule.matchAll(/\{"target".*?\}/gu)].map((match) => match[0]);
    expect(shown).toHaveLength(3);
    for (const text of shown) expect(sessionCheckOfText(text).kind).toBe('ask');
    expect(rule).toContain('A pass is no proof');
    expect(rule).toContain('`node /main/check/main.ts typecheck');
  });

  it('[SCO-04] an unsafe path of the main clone gives no command, and the file request stays (exceptional)', () => {
    for (const clone of ['/my main', '/main;id', '/ma"in', '/main$(id)']) {
      const rule = sessionCheckRuleOf(COMMAND, clone);
      expect(rule).not.toContain('node ');
      expect(rule).toContain('session-check-1.request.json');
    }
    expect(sessionCheckRuleOf([], '/main')).not.toContain('With a shell tool');
  });

  it('[SCO-05] the switch off and a scratch worktree give no rule (valid, invalid)', () => {
    const record = {
      path: TREE,
      name: 'x',
      branch: 'issue-5',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const on = { mainClone: '/main', sessionCheckCommand: COMMAND };
    expect(sessionCheckRuleFor(on, { record, baseSha: 'a' })).toBe(RULE);
    expect(
      sessionCheckRuleFor(on, { record: { ...record, scratch: true }, baseSha: 'a' }),
    ).toBeUndefined();
    expect(sessionCheckRuleFor({ mainClone: '/main' }, { record, baseSha: 'a' })).toBeUndefined();
  });
});
