import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose, isModelDecision } from '../src/index.ts';
import type { Blocker, Board, Details, Issue, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');

function issue(state: string): Issue {
  return {
    number: 1,
    title: 'issue 1',
    labels: [`stage:${state}`],
    createdAt: '2026-12-01',
    body: '',
    blockedBy: 1,
    blocking: 0,
  };
}

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function detailsOf(blockers: readonly Blocker[]): Details {
  return {
    comments: () => resolved([]),
    checksDone: () => resolved(true),
    blockers: () => resolved(blockers),
  };
}

const MODELS: Blocker = {
  number: 9,
  open: true,
  labels: ['kind:decision', 'stage:approval', 'decided-by:models'],
};
const PERSON: Blocker = { number: 9, open: true, labels: ['kind:decision', 'stage:approval'] };

async function listed(state: string, blockers: readonly Blocker[]): Promise<boolean> {
  const worker: Worker = { id: 'worker-1', model: 'gpt-6-luna', vendor: 'OpenAI', states: [state] };
  const board: Board = { issues: [issue(state)], pulls: [], claimRefs: new Set(), now: NOW };
  const picks = valueOf(await runOp(choose(board, worker, detailsOf(blockers), 5)));
  return picks.length === 1;
}

describe('pick decision blockers: unit tests generated from this BDD description: Given an item blocked by an open decision issue, When the pick lists the item for an author state or a review state, Then a decision in approval that models decided blocks no state, and the same decision with no decided-by:models label blocks a review state', () => {
  it('[PK-95] a decision in approval decided by models blocks no state (valid)', async () => {
    for (const state of ['plan', 'red', 'plan-review'])
      expect(await listed(state, [MODELS])).toBe(true);
    expect(isModelDecision(MODELS)).toBe(true);
  });

  it('[PK-96] the same decision with no decided-by:models label blocks a review state and not an author state (invalid)', async () => {
    expect(await listed('plan-review', [PERSON])).toBe(false);
    expect(await listed('plan', [PERSON])).toBe(true);
    expect(isModelDecision(PERSON)).toBe(false);
  });

  it('[PK-97] an open blocker that is no decision blocks every state, and no blocker at all blocks as unknown (exceptional)', async () => {
    const plain: Blocker = { number: 9, open: true, labels: [] };
    expect(await listed('plan', [plain])).toBe(false);
    expect(await listed('plan-review', [plain])).toBe(false);
    expect(await listed('plan', [])).toBe(false);
  });
});
