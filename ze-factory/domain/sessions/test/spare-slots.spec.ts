import { describe, expect, it } from '@rstest/core';
import type { AnswerLine } from '@better-effect/zf-model';
import { sampleAnswer } from '@better-effect/zf-testkit';
import { slotStatesOf, slotsOf } from '../src/slots.ts';
import { withSpareSlots } from '../src/spare-slots.ts';

const OPUS: AnswerLine = { harness: 'claude', model: 'claude-opus', workers: 3, states: ['plan'] };
const LUNA: AnswerLine = { harness: 'codex', model: 'gpt-6-luna', workers: 1 };
const TWO = sampleAnswer({ lines: [OPUS, LUNA] });

function modelsOf(answer: typeof TWO): readonly string[] {
  const made = slotsOf(answer, () => 'vendor');
  return made.kind === 'ok' ? made.value.map((plan) => `${plan.slot} ${plan.model}`) : [];
}

describe('spare slots: unit tests generated from this BDD description: Given the answer of a person and the size of the finishing pool, When the runner plans its slots, Then the spare slots are shared over the lines by their workers and get the numbers after all other slots, so no slot changes its model (SPS-01), a spare slot has the states of its line (SPS-02), the shares add up to the size (SPS-03), a size of zero changes nothing (SPS-04) and an answer with no worker gets no spare slot (SPS-05)', () => {
  it('[SPS-01] the first slots keep their numbers and models, and the spare slots come last (valid)', () => {
    const { answer, lines } = withSpareSlots(TWO, 4);
    expect(modelsOf(answer).slice(0, 4)).toStrictEqual(modelsOf(TWO));
    expect(modelsOf(answer).slice(4)).toStrictEqual([
      'mbp-worker-5 claude-opus',
      'mbp-worker-6 claude-opus',
      'mbp-worker-7 claude-opus',
      'mbp-worker-8 gpt-6-luna',
    ]);
    expect(lines).toStrictEqual([
      {
        seats: 3,
        spares: 3,
        slots: [1, 2, 3, 5, 6, 7].map((n) => `mbp-worker-${String(n)}`),
      },
      { seats: 1, spares: 1, slots: ['mbp-worker-4', 'mbp-worker-8'] },
    ]);
  });

  it('[SPS-02] a spare slot may work only the states of its line (valid)', () => {
    const states = slotStatesOf(withSpareSlots(TWO, 4).answer);
    expect(states.get('mbp-worker-5')).toStrictEqual(['plan']);
    expect(states.get('mbp-worker-8')).toBeUndefined();
  });

  it('[SPS-03] each size is shared out in full, the largest rest first (valid)', () => {
    for (const size of [1, 2, 3, 5, 12, 64]) {
      const { lines } = withSpareSlots(TWO, size);
      expect(lines.reduce((sum, line) => sum + line.spares, 0)).toBe(size);
    }
    expect(withSpareSlots(TWO, 1).lines.map((line) => line.spares)).toStrictEqual([1, 0]);
  });

  it('[SPS-04] a size of zero gives the same answer (invalid)', () => {
    expect(withSpareSlots(TWO, 0).answer).toBe(TWO);
  });

  it('[SPS-05] an answer with no line or no worker gets no spare slot (exceptional)', () => {
    const none = sampleAnswer({ lines: [] });
    expect(withSpareSlots(none, 5)).toStrictEqual({ answer: none, lines: [] });
    const zero = sampleAnswer({ lines: [{ ...LUNA, workers: 0 }] });
    expect(withSpareSlots(zero, 5).answer).toBe(zero);
  });
});
