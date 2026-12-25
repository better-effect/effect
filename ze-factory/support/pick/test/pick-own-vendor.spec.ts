import { describe, expect, it } from '@rstest/core';
import { sameVendorReviewersOf, vendorRulesOf } from '../src/index.ts';
import type { Board, Comment, Pick, Worker } from '../src/index.ts';
import { LUNA, PAST, board, chosen, details, issue, pull, said } from './support/pick-board.ts';

const VENDORS =
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic.';
const NAMED = `${VENDORS}\n- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model.`;
const REVIEWS: readonly string[] = ['plan-review', 'red-review', 'code-review'];

function claude(models: string, id = 'worker-1'): Worker {
  return {
    ...LUNA,
    id,
    model: 'claude-opus-5-6',
    vendor: 'Anthropic',
    vendorRules: vendorRulesOf(models),
    sameVendorReviewer: sameVendorReviewersOf(models).includes('Anthropic'),
  };
}

function boardOf(): Board {
  return board(
    [
      issue(1, ['stage:plan-review']),
      issue(2, ['stage:red-review']),
      issue(3, ['stage:code-review']),
      issue(4, ['stage:merge']),
    ],
    [pull(20, 2), pull(30, 3), pull(40, 4)],
  );
}

function written(model: string): ReadonlyMap<number, readonly Comment[]> {
  return new Map([
    [1, [said(PAST, `PLAN READY round=1 planner=worker-5 model=${model}`)]],
    [2, [said(PAST, `RED READY round=1 worker=worker-5 model=${model} sha=a`)]],
    [3, [said(PAST, `GREEN READY round=1 worker=worker-5 model=${model} sha=b`)]],
    [4, [said(PAST, `GREEN READY round=1 worker=worker-5 model=${model} sha=c`)]],
  ]);
}

function states(picks: readonly Pick[]): readonly string[] {
  const listed = picks.map((pick) => pick.state.split(':')[0] ?? pick.state);
  return [...REVIEWS, 'merge'].filter((state) => listed.includes(state));
}

describe('pick own vendor: unit tests generated from this BDD description: Given a models file that names a vendor as a same-vendor reviewer and items in each review stage and in merge that a worker of that vendor wrote, When another worker of that vendor reads the pick list with no waiver, Then the list holds the three reviews and the merge; a models file with no such line, or with the name of another vendor, keeps the reviews refused; and the author of the work never gets the review of it', () => {
  it('[PK-145] a worker of a named vendor gets the plan review, the red review and the code review of its own vendor, and the merge (valid)', async () => {
    for (const model of ['claude-sonnet-5-6', 'sonnet']) {
      const picks = await chosen(boardOf(), claude(NAMED), details(written(model)), 20);
      expect(states(picks)).toStrictEqual([...REVIEWS, 'merge']);
    }
  });

  it('[PK-146] with no line for the vendor the reviews of its own vendor stay refused (invalid)', async () => {
    const comments = details(written('claude-sonnet-5-6'));
    const other = `${VENDORS}\n- Same-vendor reviewer: OpenAI.`;
    expect(states(await chosen(boardOf(), claude(VENDORS), comments, 20))).toStrictEqual([]);
    expect(states(await chosen(boardOf(), claude(other), comments, 20))).toStrictEqual([]);
  });

  it('[PK-147] the author of the work never gets its review, also under the line of its vendor (exceptional)', async () => {
    const picks = await chosen(
      boardOf(),
      claude(NAMED, 'worker-5'),
      details(written('claude-sonnet-5-6')),
      20,
    );
    expect(states(picks)).toStrictEqual([]);
  });

  it('[PK-148] the reviewers of a models file hold a named vendor only, and no text names none (valid, invalid)', () => {
    expect(sameVendorReviewersOf(NAMED)).toStrictEqual(['Anthropic']);
    expect(sameVendorReviewersOf(NAMED)).not.toContain('OpenAI');
    expect(sameVendorReviewersOf('')).toStrictEqual([]);
  });
});
