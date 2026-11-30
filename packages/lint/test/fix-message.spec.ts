/*
Feature: Every rule message names a fix (packages/lint, src/catalogue.ts)
  As an agent that reads lint findings and the maintainer who adds rules
  I want a check that every message of every rule carries a non-empty "Fix:" part
  So that no finding tells the reader what is wrong without saying what to type

  Task T-1142 (DL-49, lint plan 2.3 last bullets and 3.4 row 5; D-H7-07 drops the short prefix, so the finding id is
  better-effect/fix-message-missing). The check takes a plugin-like object and returns findings; it never throws for a bad message.

  @DL-49
  Scenario: the shipped plugin passes
    Given the plugin that the package exports
    When its messages are checked
    Then no finding is returned

  @DL-49
  Scenario: every catalogue row, built, backlog and borrowed, passes
    Given a plugin-like object whose rules carry the messages of every catalogue row as messagesOf builds them
    When its messages are checked
    Then no finding is returned

  @DL-49
  Scenario: a message without a Fix part is reported
    Given a rule whose message has only a description
    When its messages are checked
    Then one finding is returned with id better-effect/fix-message-missing
    And it names the rule, the message id and the message text

  @DL-49
  Scenario: a Fix part with nothing to do is reported
    Given messages whose text ends right after "Fix:", holds only blanks after it, or only punctuation after it
    When they are checked
    Then each one is reported

  @DL-49
  Scenario: the marker is case sensitive
    Given a message that says "fix:" in lower case and nothing else
    When it is checked
    Then it is reported

  @DL-49
  Scenario: findings follow rule order, then message order
    Given two rules where the first has one good and one bad message and the second has one bad message
    When they are checked
    Then the findings list the first rule bad message and then the second rule bad message, one finding per bad message

  @DL-49
  Scenario: exceptional shapes do not throw
    Given an empty set of rules, a rule without meta, a rule with meta but no messages, and a message value that is not text
    When they are checked
    Then an empty set, a rule without meta and a rule with no messages give no finding
    And the value that is not text is reported

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { plugin } from '../src/index.ts';
import { CATALOGUE, FIX_MESSAGE_MISSING, checkFixMessages, messagesOf } from '../src/catalogue.ts';

interface Rule {
  readonly meta?: { readonly messages?: Readonly<Record<string, unknown>> };
}

function pluginOf(rules: Readonly<Record<string, Rule>>): Parameters<typeof checkFixMessages>[0] {
  return { rules } as Parameters<typeof checkFixMessages>[0];
}

function ruleWith(messages: Readonly<Record<string, unknown>>): Rule {
  return { meta: { messages } };
}

describe('fix-message check', () => {
  it('[DL-49] the shipped plugin passes', () => {
    expect(checkFixMessages(plugin)).toEqual([]);
  });

  it('[DL-49] every catalogue row, built, backlog and borrowed, passes', () => {
    const rules: Record<string, Rule> = {};
    for (const row of CATALOGUE) rules[row.id] = ruleWith(messagesOf(row.id));
    expect(Object.keys(rules).length).toBeGreaterThan(0);
    expect(checkFixMessages(pluginOf(rules))).toEqual([]);
  });

  it('[DL-49] a message without a Fix part is reported', () => {
    const found = checkFixMessages(pluginOf({ demo: ruleWith({ bad: 'Something is wrong' }) }));
    expect(FIX_MESSAGE_MISSING).toBe('better-effect/fix-message-missing');
    expect(found).toEqual([
      {
        id: 'better-effect/fix-message-missing',
        rule: 'demo',
        messageId: 'bad',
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
    expect(found.map((finding) => finding.messageId)).toEqual(['ends', 'blank', 'dots']);
  });

  it('[DL-49] the marker is case sensitive', () => {
    const found = checkFixMessages(
      pluginOf({ demo: ruleWith({ low: 'Wrong thing. fix: do it' }) }),
    );
    expect(found.map((finding) => finding.messageId)).toEqual(['low']);
  });

  it('[DL-49] findings follow rule order, then message order', () => {
    const found = checkFixMessages(
      pluginOf({
        first: ruleWith({ good: 'Wrong. Fix: rename it', bad1: 'Wrong', bad2: 'Wrong. Fix:' }),
        second: ruleWith({ bad3: 'Wrong' }),
      }),
    );
    expect(found.map((finding) => `${finding.rule}/${finding.messageId}`)).toEqual([
      'first/bad1',
      'first/bad2',
      'second/bad3',
    ]);
  });

  it('[DL-49] exceptional shapes do not throw', () => {
    expect(checkFixMessages(pluginOf({}))).toEqual([]);
    expect(checkFixMessages(pluginOf({ nometa: {}, nomessages: { meta: {} } }))).toEqual([]);
    const found = checkFixMessages(pluginOf({ demo: ruleWith({ num: 42 }) }));
    expect(found.map((finding) => finding.messageId)).toEqual(['num']);
  });
});
