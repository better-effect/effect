import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { EffectKind, WorkState } from '@better-effect/zf-model';
import { allowedEffectsOf } from '../src/index.ts';

const THREAD_KINDS: readonly EffectKind[] = [
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
  'convert-pr-to-draft',
];

function holding(kind: EffectKind): readonly WorkState[] {
  return WORK_STATE_NAMES.filter((state) => allowedEffectsOf(state).includes(kind));
}

describe('allow lists of the thread effects: unit tests generated from this BDD description: Given the allowed effects of each work state, When a thread effect or the conversion to draft is looked up, Then only the states whose route asks for it allow it', () => {
  it('[EFTH-20] reply-thread and resolve-thread are allowed in red and green, resolve-thread also in code review (valid)', () => {
    expect(holding('reply-thread')).toStrictEqual(['red', 'green']);
    expect(holding('resolve-thread')).toStrictEqual(['red', 'green', 'code-review']);
  });

  it('[EFTH-21] reopen-thread is allowed in code review only (valid)', () => {
    expect(holding('reopen-thread')).toStrictEqual(['code-review']);
  });

  it('[EFTH-22] convert-pr-to-draft is allowed in red and green only (valid)', () => {
    expect(holding('convert-pr-to-draft')).toStrictEqual(['red', 'green']);
  });

  it('[EFTH-23] plan, plan review, red review, merge and decide allow no thread effect and no conversion (invalid)', () => {
    for (const state of ['plan', 'plan-review', 'red-review', 'merge', 'decide'] as const) {
      const allowed = allowedEffectsOf(state);
      expect(THREAD_KINDS.filter((kind) => allowed.includes(kind))).toStrictEqual([]);
    }
  });

  it('[EFTH-24] dismiss-review stays allowed in code review only, so that the old request-changes review can be dismissed (exceptional)', () => {
    expect(holding('dismiss-review')).toStrictEqual(['code-review']);
  });
});
