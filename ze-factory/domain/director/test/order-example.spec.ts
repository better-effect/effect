import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { checkSequence } from '@better-effect/zf-effects';
import { allowedEffectsOf, tableOf } from '@better-effect/zf-process-rules';
import { sampleOrder } from '@better-effect/zf-testkit';
import { exampleResultOf } from '@better-effect/zf-work-order';
import { reviewProblem } from '../src/proposal.ts';

describe('order-example: unit tests generated from this BDD description: Given the example result that a work order shows, When the director checks its evidence and the order of its effects, Then the example of each state passes, and the same example with no verification is refused', () => {
  const orders = WORK_STATE_NAMES.filter((state) => state !== 'decide').map((state) =>
    sampleOrder({
      state,
      workflow: { name: 'Features', expedited: false },
      allowedEffects: allowedEffectsOf(state),
    }),
  );

  it('[DOE-01] the example of each delivery state passes the evidence check and the check of the effect order (valid)', () => {
    for (const order of orders) {
      const result = exampleResultOf(order);
      expect(reviewProblem(order, result), order.state).toBeUndefined();
      expect(
        checkSequence(result.effects, tableOf(), result, order.state),
        order.state,
      ).toStrictEqual([]);
    }
  });

  it('[DOE-02] the example with verification left out or blank is refused with the text that asks for it (invalid, exceptional)', () => {
    for (const order of orders) {
      const { verification, ...bare } = exampleResultOf(order);
      expect(verification).toBeDefined();
      for (const result of [bare, { ...bare, verification: '  ' }]) {
        expect(reviewProblem(order, result), order.state).toContain(
          'Describe the evidence in verification.',
        );
      }
    }
  });
});
