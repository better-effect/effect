import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { ResultFile, WorkOrder, WorkState } from '@better-effect/zf-model';
import { allowedEffectsOf } from '@better-effect/zf-process-rules';
import { sampleOrder } from '@better-effect/zf-testkit';
import {
  EVIDENCE_EFFECTS,
  exampleBodiesOf,
  exampleLines,
  exampleResultOf,
} from '../src/result-example.ts';
import { RESULT_SCHEMA, resultProblems } from '../src/result-schema.ts';
import { checkResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import { renderOrder } from '../src/work-order-text.ts';

const HEAD = 'c'.repeat(40);

function orderOf(state: WorkState, patch: Partial<WorkOrder> = {}): WorkOrder {
  return sampleOrder({
    state,
    workflow: { name: 'Bug fixes', expedited: false },
    allowedEffects: allowedEffectsOf(state),
    ...patch,
  });
}

function contextOf(order: WorkOrder): ResultContext {
  return {
    runId: order.runId,
    state: order.state,
    issue: order.issue.number,
    vendor: order.vendor,
    runDir: order.runDir,
    allowed: order.allowedEffects,
    done: [],
    pickPosted: false,
    facts: new Map(
      exampleBodiesOf(order).map((body) => [
        `${order.runDir}/${body.file}`,
        { kind: 'ok' as const, size: 10 },
      ]),
    ),
  };
}

function evidenceNeeded(result: ResultFile): boolean {
  return result.effects.some((effect) => EVIDENCE_EFFECTS.includes(effect.kind));
}

describe('result-example: unit tests generated from this BDD description: Given a work order of a state, When its example result is made, Then the example of each state passes the schema and the intake (REX-01), it holds verification when an effect needs it and the order names the field as required (REX-02), it follows the PR of the item (REX-03), a decide order shows the pick and no verification (REX-04), an order with no workflow asks for no verification (REX-05), the example of a code state holds the change with the head of the order and names no passed gate (REX-06), and a plan review offers the swap past the tests only where the director accepts it (REX-07)', () => {
  it('[REX-01] the example of each state passes the schema, the intake checks and its body files are listed (valid)', () => {
    for (const state of WORK_STATE_NAMES) {
      for (const pull of [null, { number: 4, branch: 'issue-1', headSha: HEAD, draft: true }]) {
        const order = orderOf(state, { pull });
        const result = exampleResultOf(order);
        expect(resultProblems(result), state).toStrictEqual([]);
        expect(checkResult(result, contextOf(order)), state).toStrictEqual([]);
        expect(renderOrder(order)).toContain(JSON.stringify(result, undefined, 2));
      }
    }
  });

  it('[REX-02] an example with an effect that needs evidence holds verification, and the order says that it is required (valid)', () => {
    for (const state of WORK_STATE_NAMES) {
      const order = orderOf(state);
      const result = exampleResultOf(order);
      expect((result.verification ?? '') !== '', state).toBe(evidenceNeeded(result));
      expect(renderOrder(order)).toContain('- `verification`: REQUIRED in each result that holds');
    }
    expect(renderOrder(orderOf('plan'))).toContain(
      'one of the effects `swap-state-label`, `close-issue`. A top-level field, 1 to 2000 characters',
    );
    expect(JSON.stringify(RESULT_SCHEMA)).toContain('Required, and not empty, when effects holds');
  });

  it('[REX-03] a red or green example opens the PR when none exists and marks a draft ready in green only (valid)', () => {
    const kinds = (state: WorkState, pull: WorkOrder['pull']): readonly string[] =>
      exampleResultOf(orderOf(state, { pull })).effects.map((effect) => effect.kind);
    const draft = { number: 4, branch: 'issue-1', headSha: HEAD, draft: true };
    expect(kinds('red', null)).toStrictEqual(['push', 'open-pr', 'comment', 'swap-state-label']);
    expect(kinds('red', draft)).toStrictEqual(['push', 'comment', 'swap-state-label']);
    expect(kinds('green', draft)).toStrictEqual([
      'push',
      'mark-pr-ready',
      'comment',
      'swap-state-label',
    ]);
    expect(kinds('green', { ...draft, draft: false })).toStrictEqual([
      'push',
      'comment',
      'swap-state-label',
    ]);
    expect(exampleLines(orderOf('code-review', { pull: draft })).join('\n')).toContain(
      `sha=${HEAD}`,
    );
  });

  it('[REX-04] a decide example is the pick with its label and its request, with no verification and no needs-input line (exceptional)', () => {
    const result = exampleResultOf(orderOf('decide'));
    expect(result.outcome).toBe('needs-input');
    expect(result.requests).toHaveLength(1);
    expect(result.verification).toBeUndefined();
    const text = exampleLines(orderOf('decide')).join('\n');
    expect(text).toContain('The second result has no request.');
    expect(text).not.toContain('`needs-input`: no `releaseReason`');
  });

  it('[REX-05] an order with no workflow, or with no effect that needs evidence, does not name verification (invalid)', () => {
    const { workflow, ...plain } = orderOf('plan');
    expect(workflow).toBeDefined();
    expect(renderOrder(plain)).not.toContain('verification');
    expect(exampleResultOf(plain).verification).toBeUndefined();
    expect(renderOrder(orderOf('plan', { allowedEffects: ['comment'] }))).not.toContain(
      'verification',
    );
  });

  it('[REX-06] the example of a code state holds a change on the head of the order and claims no gate, and no other example holds one (valid, invalid)', () => {
    for (const state of WORK_STATE_NAMES) {
      const order = orderOf(state);
      const { change, verification } = exampleResultOf(order);
      const code = state === 'red' || state === 'green';
      expect(change?.base, state).toBe(code ? order.worktree?.baseSha : undefined);
      expect(verification ?? '', state).not.toContain('passed');
      expect(exampleLines(order).join('\n').includes('leave `change` out'), state).toBe(code);
      expect(exampleResultOf({ ...order, worktree: null }).change, state).toBeUndefined();
    }
  });

  it('[REX-07] a plan review offers the swap to green for a workflow that may skip the tests, and never for one that needs them or that is unknown (valid, invalid, exceptional)', () => {
    const offers = (name: string): boolean =>
      exampleLines(orderOf('plan-review', { workflow: { name, expedited: false } }))
        .join('\n')
        .includes('plan-approve-no-red');
    expect(offers('Refactors')).toBe(true);
    expect(offers('Features')).toBe(false);
    expect(offers('no such workflow')).toBe(false);
    const { workflow, ...plain } = orderOf('plan-review');
    expect(workflow).toBeDefined();
    expect(exampleLines(plain).join('\n')).toContain('plan-approve-no-red');
  });
});
