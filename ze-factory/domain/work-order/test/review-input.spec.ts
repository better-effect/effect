import { describe, expect, it } from '@rstest/core';
import { comment, itemOf } from '@better-effect/zf-process-rules/testkit';
import { reviewInputs } from '../src/review-input.ts';
import { INPUT_FILE_LIMIT } from '../src/input-bounds.ts';
import { byteLength } from '../src/input-cut.ts';

const VERDICT = 'VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=plan-review reviewer=reviewer sha=-\n';

describe('review handoff', () => {
  it('retains resolved findings for full re-review while authors see open work', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(
          1,
          `${VERDICT}FINDING #12/F1 critical | wrong | correct\nFINDING #12/F2 minor | clarity | reword`,
        ),
        comment(2, `${VERDICT}VERIFY #12/F1 resolved | verified behavior`),
      ],
    });
    const review = reviewInputs(snapshot, 'plan-review').join('');
    expect(review).toContain('verified behavior');
    expect(review).toContain('#12/F2');
    expect(reviewInputs(snapshot, 'plan').join('')).not.toContain('#12/F1');
    expect(reviewInputs(snapshot, 'plan').join('')).toContain('#12/F2');
    expect(reviewInputs(snapshot, 'decide')).toEqual([]);
  });
  it('keeps every event across multiple bounded files', () => {
    const snapshot = itemOf({
      issueComments: Array.from({ length: 8 }, (_, i) =>
        comment(
          i + 1,
          `${VERDICT}FINDING #12/F${String(i + 1)} minor | ${'ü'.repeat(16000)} | fix`,
        ),
      ),
    });
    const pages = reviewInputs(snapshot, 'code-review');
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((text) => byteLength(text) <= INPUT_FILE_LIMIT)).toBe(true);
    expect(pages.join('').match(/FINDING #12/gu)).toHaveLength(8);
  });
  it('splits a single large observation at code point boundaries and preserves its full text', () => {
    const evidence = '😀'.repeat(55000);
    const snapshot = itemOf({
      issueComments: [comment(1, `${VERDICT}FINDING #12/F1 critical | ${evidence} | correct`)],
    });
    const parts = reviewInputs(snapshot, 'plan-review');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part !== '' && byteLength(part) <= INPUT_FILE_LIMIT)).toBe(true);
    expect(parts.join('')).toContain(evidence);
  });
});
