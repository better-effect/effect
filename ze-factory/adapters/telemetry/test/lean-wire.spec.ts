import { describe, expect, it } from '@rstest/core';
import type { UsageEvent } from '../src/model.ts';
import { answerMessage, answerOfMessage } from '../src/lean-wire.ts';

const BASE: UsageEvent = {
  harness: 'claude',
  sessionID: 's-1',
  time: 5,
  model: 'm',
  tokensIn: 10,
  tokensCached: 4,
  tokensOut: 2,
  cost: 0,
};

function answerWith(usage: readonly unknown[]): unknown {
  return { index: 3, prompts: [], usage };
}

describe('lean wire: unit tests generated from this BDD description: Given the answer message of a scan worker, When the usage rows are read back, Then the count of requests of a row is kept when it is a number, a row without it has none, and a row with a wrong field is refused (LWR-01, LWR-02, LWR-03)', () => {
  it('[LWR-01] a usage row keeps its count of requests and its cache writes through the message (valid)', () => {
    const usage = { ...BASE, tokensCacheWrite: 3, requests: 40 };
    const answer = answerOfMessage(answerWith([usage]));
    expect(answer?.index).toBe(3);
    expect(answer?.value).toStrictEqual({ kind: 'ok', value: { prompts: [], usage: [usage] } });
  });

  it('[LWR-02] a usage row with no count of requests has none, and a row with a text count has none (valid, invalid)', () => {
    const answer = answerOfMessage(answerWith([BASE, { ...BASE, requests: '40' }]));
    expect(answer?.value).toStrictEqual({
      kind: 'ok',
      value: { prompts: [], usage: [BASE, BASE] },
    });
  });

  it('[LWR-03] a usage row with a wrong field refuses the whole answer, and a good answer survives the round trip (invalid, exceptional)', () => {
    expect(answerOfMessage(answerWith([{ ...BASE, tokensIn: 'many' }]))).toBeUndefined();
    expect(answerOfMessage('not a message')).toBeUndefined();
    const sent = answerMessage(3, {
      kind: 'ok',
      value: { prompts: [], usage: [{ ...BASE, requests: 2 }] },
    });
    expect(answerOfMessage(sent)?.value).toStrictEqual({
      kind: 'ok',
      value: { prompts: [], usage: [{ ...BASE, requests: 2 }] },
    });
  });
});
