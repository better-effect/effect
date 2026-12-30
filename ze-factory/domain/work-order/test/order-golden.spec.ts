import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { OrderPointer, WorkOrder, WorkState } from '@better-effect/zf-model';
import { allowedEffectsOf, packLines } from '@better-effect/zf-process-rules';
import type { StatePack } from '@better-effect/zf-process-rules';
import { sampleOrder } from '@better-effect/zf-testkit';
import { orderKindOf, orderRulesOf } from '../src/order-rules.ts';
import { renderOrder } from '../src/work-order-text.ts';

const GOLDEN = path.join(import.meta.dirname, 'golden');
const HEAD = 'c'.repeat(40);

const PACK: StatePack = {
  sections: [{ path: 'process/routes/entry.md', lines: ['Do:', '- Do the step.'] }],
  values: ['- `beat`: Beat at least every 5 minutes.'],
  rows: ['- Blocked by an issue.'],
  knowledge: [{ path: 'process/a.md', bytes: 10 }],
  later: [{ path: 'process/rare.md', bytes: 20 }],
  ends: ['process/routes/in-green.md'],
  sources: [{ path: 'process/routes/entry.md', digest: 'd'.repeat(64) }],
};

const POINTERS: readonly OrderPointer[] = [
  { path: 'packages/a/src/x.ts', from: 'diff', ranges: ['4-9'], spec: 'packages/a/test/x.spec.ts' },
  { path: 'packages/a/src/new.ts', from: 'issue', ranges: [], note: 'no such file yet' },
];

const READ_STATES: readonly WorkState[] = ['plan', 'plan-review', 'decide'];
const CODE_STATES: readonly WorkState[] = ['red', 'green'];

function orderFor(state: WorkState, patch: Partial<WorkOrder> = {}): WorkOrder {
  const reads = READ_STATES.includes(state);
  const bare = reads || state === 'merge';
  const base = sampleOrder();
  const worktree = bare ? null : base.worktree;
  const allowedEffects = allowedEffectsOf(state);
  return sampleOrder({
    state,
    worktree,
    allowedEffects,
    round: 1,
    workflow: { name: 'Features', expedited: false },
    pull: reads ? null : { number: 4, branch: 'issue-3562', headSha: HEAD, draft: state === 'red' },
    originMain: base.mainSha,
    markerRows: [{ key: 'question', text: '`QUESTION`.' }],
    pack: PACK.sources,
    ...(bare ? {} : { pointers: POINTERS }),
    rules: orderRulesOf(
      worktree?.path ?? null,
      [],
      orderKindOf({ worktree, allowedEffects }),
      CODE_STATES.includes(state),
    ),
    ...patch,
  });
}

function stableOf(text: string): string {
  return text.slice(0, text.indexOf('\n\n# The item of run '));
}

describe('order-golden: unit tests generated from this BDD description: Given an order of each state with the steps of its process files, When it is rendered, Then the whole text is the golden file of the state (OGO-01), the first part is the same for two items (OGO-02), and an order with no steps keeps the pointer to the entry file (OGO-03)', () => {
  for (const state of WORK_STATE_NAMES) {
    it(`[OGO-01] the order of ${state} is the golden text (valid)`, async () => {
      await expect(renderOrder(orderFor(state), PACK)).toMatchFileSnapshot(
        path.join(GOLDEN, `${state}.txt`),
      );
    });
  }

  it('[OGO-02] two items of one state share the bytes of the first part, and it holds no id of an item (valid)', () => {
    const base = sampleOrder();
    const one = stableOf(renderOrder(orderFor('plan'), PACK));
    const two = stableOf(
      renderOrder(
        orderFor('plan', { runId: 'other@1', round: 3, issue: { ...base.issue, number: 9 } }),
        PACK,
      ),
    );
    expect(one).toBe(two);
    expect(one).toBe(['# Work order', '', ...packLines(PACK)].join('\n'));
    expect(one).not.toContain(base.runId);
  });

  it('[OGO-03] an order with no steps names the entry file to read, and one with steps does not (invalid)', () => {
    const { pack, ...bare } = orderFor('plan');
    expect(pack).toHaveLength(1);
    expect(renderOrder(bare)).toContain('Read `/work/effect/process/routes/in-plan.md` and follow');
    expect(renderOrder(orderFor('plan'), PACK)).not.toContain('and follow it from there');
  });
});
