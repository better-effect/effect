import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { approvedEstimate } from '../src/batch-plan.ts';
import { coverageOf } from '../src/batch-finish.ts';

function note(id: number, body: string, trusted = true): TrackerComment {
  const at = new Date(1700000000000 + id).toISOString();
  return {
    id,
    createdAt: at,
    updatedAt: at,
    author: 'reviewer',
    url: `https://example.org/c/${String(id)}`,
    body,
    trusted,
  };
}
describe('trusted batch evidence', () => {
  const ready = 'PLAN READY round=1 planner=alex model=a\nPlanned added lines: 138';
  const approved = 'VERDICT: APPROVED\nROUND: 1\nstage=plan-review reviewer=bob model=b';
  const plan = '## How\nPlanned added lines: 138\n### `packages/core/src/index.ts`';
  it('only uses the current approved estimate with a matching file list', () => {
    const rows = [note(1, ready), note(2, approved)];
    expect(approvedEstimate(plan, rows)).toEqual({
      lines: 138,
      files: ['packages/core/src/index.ts'],
    });
    expect(approvedEstimate(plan.replace('138', '1'), rows)).toBeUndefined();
    expect(approvedEstimate(plan, [...rows, note(3, ready)])).toBeUndefined();
    expect(approvedEstimate(plan, [note(1, ready), note(2, approved, false)])).toBeUndefined();
  });
  it('requires member proof in the latest approved code verdict for the merged head', () => {
    const approval = `${approved.replace('plan-review', 'code-review')} sha=abc`;
    const review = note(
      2,
      `${
        approval
      }\nBATCH VERIFIED #4 | reproducible\n> BATCH VERIFIED #5 | quoted\n~~~\nBATCH VERIFIED #6 | code\n~~~`,
    );
    expect([...coverageOf([review], 'abc')]).toEqual([4]);
    expect(coverageOf([review], 'def').size).toBe(0);
    expect(coverageOf([review, note(3, 'VERDICT: CHANGES_REQUESTED')], 'abc').size).toBe(0);
  });
});
