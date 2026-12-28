import { describe, expect, it } from '@rstest/core';
import { slotOf } from '../src/index.ts';

const AGENT = 'octo/mbp/mbp-worker-1';

describe('agent-id: unit tests generated from this BDD description: Given the first line of a work order or an old worker brief, When slotOf reads it, Then the slot is the whole agent id with its slashes, an old brief keeps its short id, and a text with no worker gives no slot and no throw', () => {
  it('[OAI-01] the line of the work order with an agent id gives the whole agent id', () => {
    expect(slotOf(`You are worker ${AGENT}, model gpt-x, vendor openai.`)).toBe(AGENT);
  });

  it('[OAI-02] the old briefs give the same slot as before', () => {
    expect(slotOf('You are worker worker-13, model m')).toBe('worker-13');
    expect(slotOf('you are worker worker-7. Read the process')).toBe('worker-7');
  });

  it('[OAI-03] a brief with no id after the words gives no worker slot', () => {
    expect(slotOf('you are worker\nnext')).toBeUndefined();
  });

  it('[OAI-04] a brief of 10000 characters with no worker and no role phrase gives no slot', () => {
    expect(slotOf('x'.repeat(10_000))).toBeUndefined();
  });
});
