import { describe, expect, it } from '@rstest/core';
import plugin from '../src/lint.plugin.ts';
import { CATALOGUE, FIX_MESSAGE_MISSING, checkFixMessages, messagesOf } from '../src/catalogue.ts';

interface Rule {
  readonly meta?: { readonly messages?: Readonly<Record<string, unknown>> };
}

function pluginOf(rules: Readonly<Record<string, Rule>>): Parameters<typeof checkFixMessages>[0] {
  return { rules };
}

function ruleWith(messages: Readonly<Record<string, unknown>>): Rule {
  return { meta: { messages } };
}

describe('fix-message check', () => {
  it('[DL-49] the shipped plugin passes', () => {
    expect(checkFixMessages(plugin)).toStrictEqual([]);
  });

  it('[DL-49] every catalogue row, built, backlog and borrowed, passes', () => {
    const rules: Record<string, Rule> = {};
    for (const row of CATALOGUE) rules[row.id] = ruleWith(messagesOf(row.id));
    expect(Object.keys(rules).length).toBeGreaterThan(0);
    expect(checkFixMessages(pluginOf(rules))).toStrictEqual([]);
  });

  it('[DL-49] a message without a Fix part is reported', () => {
    const found = checkFixMessages(pluginOf({ demo: ruleWith({ bad: 'Something is wrong' }) }));
    expect(FIX_MESSAGE_MISSING).toBe('better-effect/fix-message-missing');
    expect(found).toStrictEqual([
      {
        id: 'better-effect/fix-message-missing',
        rule: 'demo',
        messageID: 'bad',
        message: 'Something is wrong',
      },
    ]);
  });

  it('[DL-49] a Fix part with nothing to do is reported', () => {
    const messages = {
      ends: 'Wrong thing. Fix:',
      blank: 'Wrong thing. Fix:    ',
      dots: 'Wrong thing. Fix: ...',
    };
    const found = checkFixMessages(pluginOf({ demo: ruleWith(messages) }));
    expect(found.map((finding) => finding.messageID)).toStrictEqual(['ends', 'blank', 'dots']);
  });

  it('[DL-49] the marker is case sensitive', () => {
    const found = checkFixMessages(
      pluginOf({ demo: ruleWith({ low: 'Wrong thing. fix: do it' }) }),
    );
    expect(found.map((finding) => finding.messageID)).toStrictEqual(['low']);
  });

  it('[DL-49] findings follow rule order, then message order', () => {
    const found = checkFixMessages(
      pluginOf({
        first: ruleWith({ good: 'Wrong. Fix: rename it', bad1: 'Wrong', bad2: 'Wrong. Fix:' }),
        second: ruleWith({ bad3: 'Wrong' }),
      }),
    );
    expect(found.map((finding) => `${finding.rule}/${finding.messageID}`)).toStrictEqual([
      'first/bad1',
      'first/bad2',
      'second/bad3',
    ]);
  });

  it('[DL-49] exceptional shapes do not throw', () => {
    expect(checkFixMessages(pluginOf({}))).toStrictEqual([]);
    expect(checkFixMessages(pluginOf({ nometa: {}, nomessages: { meta: {} } }))).toStrictEqual([]);
    const found = checkFixMessages(pluginOf({ demo: ruleWith({ num: 42 }) }));
    expect(found.map((finding) => finding.messageID)).toStrictEqual(['num']);
  });
});
