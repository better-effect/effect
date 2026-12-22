import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { orderProblems, parseWorkOrder } from '../src/work-order-schema.ts';
import { sampleOrder } from '@better-effect/zf-testkit';

describe('work-order-schema: unit tests generated from this BDD description: Given a work order of each state, a missing key, an extra key, a wrong enum, a wrong type and a text that is no order, When the order is checked and parsed, Then a valid order has no problem and parses to the same value, each defect is named with its path, and a bad text gives undefined and no throw', () => {
  it('[ADWS-01] an order of each of the eight states has no problem and parses to the same value', () => {
    for (const state of WORK_STATE_NAMES) {
      const order = sampleOrder({ state });
      expect(orderProblems(order)).toStrictEqual([]);
      expect(parseWorkOrder(JSON.stringify(order, undefined, 2))).toStrictEqual(order);
    }
  });

  it('[ADWS-02] an order with no worktree, no pull and a null round is valid', () => {
    const order = sampleOrder({ worktree: null, pull: null, round: null });
    expect(orderProblems(order)).toStrictEqual([]);
  });

  it('[ADWS-03] a missing facts key is named', () => {
    const order: Record<string, unknown> = { ...sampleOrder() };
    delete order['facts'];
    expect(orderProblems(order)).toStrictEqual(['#: missing required property facts']);
  });

  it('[ADWS-04] an extra key of the order and of the facts is named', () => {
    expect(orderProblems({ ...sampleOrder(), extra: 1 })).toStrictEqual([
      '#/extra: unknown property',
    ]);
    const facts = { ...sampleOrder().facts, extra: 1 };
    expect(orderProblems({ ...sampleOrder(), facts })).toStrictEqual([
      '#/facts/extra: unknown property',
    ]);
  });

  it('[ADWS-05] a state that is not one of the eight is named', () => {
    expect(orderProblems({ ...sampleOrder(), state: 'nope' })[0]).toContain(
      '#/state: "nope" is not one of',
    );
  });

  it('[ADWS-06] a limit that is no whole number is named, and a whole number other than 5 or 3 passes', () => {
    expect(
      orderProblems({ ...sampleOrder(), limits: { inputRounds: 4, gateRounds: 7 } }),
    ).toStrictEqual([]);
    expect(
      orderProblems({ ...sampleOrder(), limits: { inputRounds: 4.5, gateRounds: 3 } }),
    ).toStrictEqual(['#/limits/inputRounds: expected type integer']);
  });

  it('[ADWS-07] a text that is no JSON, null or an array gives undefined and no throw', () => {
    for (const text of ['{', 'null', '[]', '', '{"version":1}'])
      expect(parseWorkOrder(text)).toBeUndefined();
  });

  it('[ADWS-08] a wrong type of a field is named with its path', () => {
    expect(
      orderProblems({ ...sampleOrder(), issue: { number: 'x', title: 't', url: 'u' } }).join(' '),
    ).toContain('#/issue/number');
  });

  it('[ADWS-20] a work order with independence waived passes the schema (valid)', () => {
    const base = sampleOrder({ state: 'plan-review' });
    const order = { ...base, facts: { ...base.facts, independence: 'waived' } };
    expect(orderProblems(order)).toStrictEqual([]);
    expect(parseWorkOrder(JSON.stringify(order, undefined, 2))).toStrictEqual(order);
  });

  it('[ADWS-21] a work order with independence none fails the schema with the field named (invalid)', () => {
    const base = sampleOrder({ state: 'plan-review' });
    const problems = orderProblems({ ...base, facts: { ...base.facts, independence: 'none' } });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('#/facts/independence: "none" is not one of');
  });
});
