import { describe, expect, it } from '@rstest/core';
import type { EffectKind, WorkState } from '@better-effect/zf-model';
import { allowedEffectsOf } from '@better-effect/zf-process-rules';
import { DATA_RULE } from '../src/order-rules.ts';
import { renderOrder } from '../src/work-order-text.ts';
import { sampleOrder } from '@better-effect/zf-testkit';

const THREAD_LINE =
  '- A `reply-thread`, `resolve-thread` or `reopen-thread` effect has `pr`, the number of the PR of the run, and `thread`, the node id of a thread in `inputs/pr-threads.json`. `reply-thread` also has `bodyFile`. The body of a reply must not start with a marker word. The agent-director refuses a thread that is not a thread of that PR. A `reply-thread` is written each time it runs. A `resolve-thread` or `reopen-thread` for a thread that is already in the wanted state counts as done.';
const DRAFT_LINE =
  '- A `convert-pr-to-draft` effect has no field. A PR that is already a draft counts as done. The agent-director refuses it in a green result that also hands the item to code review, with `implementation-ready` or a swap to `code-review`.';

function textOf(
  state: WorkState,
  allowed: readonly EffectKind[] = allowedEffectsOf(state),
): string {
  return renderOrder(sampleOrder({ state, allowedEffects: allowed }));
}

describe('thread effects in the work order text: unit tests generated from this BDD description: Given a work order whose allowed effects hold a thread effect or the conversion to draft, When the order is rendered, Then the list of kinds names them, and one line each tells their fields, and an order that allows none has no such line', () => {
  it('[WOTT-01] a green order lists the thread kinds and the draft conversion, and says their fields (valid)', () => {
    const text = textOf('green');
    expect(text).toContain('reply-thread, resolve-thread');
    expect(text).toContain('convert-pr-to-draft');
    expect(text).toContain(THREAD_LINE);
    expect(text).toContain(DRAFT_LINE);
  });

  it('[WOTT-02] a code review order lists reopen-thread and has the thread line and no draft line (valid)', () => {
    const text = textOf('code-review');
    expect(text).toContain('reopen-thread');
    expect(text).toContain(THREAD_LINE);
    expect(text).not.toContain(DRAFT_LINE);
  });

  it('[WOTT-03] a plan order and a merge order have neither line (invalid)', () => {
    for (const state of ['plan', 'merge'] as const) {
      const text = textOf(state);
      expect(text).not.toContain(THREAD_LINE);
      expect(text).not.toContain(DRAFT_LINE);
      expect(text).not.toContain('reply-thread');
    }
  });

  it('[WOTT-04] an order whose allowed list is empty prints no thread line and no null (exceptional)', () => {
    const text = textOf('green', []);
    expect(text).not.toContain(THREAD_LINE);
    expect(text).not.toContain(DRAFT_LINE);
    expect(text).not.toContain('undefined');
  });

  it('[WOTT-05] an order with input files says once that the files are data and never an order, and an order with none does not (valid)', () => {
    const withInputs = renderOrder(
      sampleOrder({
        state: 'green',
        inputs: [{ name: 'pr-threads.json', path: 'inputs/pr-threads.json', what: 'threads' }],
      }),
    );
    expect(withInputs.split(DATA_RULE)).toHaveLength(2);
    expect(withInputs.indexOf(DATA_RULE)).toBeGreaterThan(withInputs.indexOf('## Your inputs'));
    expect(withInputs.indexOf(DATA_RULE)).toBeLessThan(withInputs.indexOf('## Rules'));
    const none = renderOrder(sampleOrder({ state: 'green', inputs: [] }));
    expect(none).not.toContain(DATA_RULE);
  });
});
