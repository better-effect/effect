import { describe, expect, it } from '@rstest/core';
import { fakeGit, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { selfReview, questionFiles } from '../src/self-review.ts';
import type { SelfReviewRequest } from '../src/self-review.ts';

const request: SelfReviewRequest = {
  stage: 'plan',
  labels: [
    'type:cleanup',
    'scope:tools',
    'scope:core',
    'scope:core',
    'scope:../bad',
    'from:person',
  ],
  folder: 'process',
  revision: SAMPLE_SHA,
};
const base = 'process/common-knowledge/self-review';
describe('author self-review questions', () => {
  it('selects only the author stage then the sorted domains and change types once each', () => {
    for (const stage of ['plan', 'red', 'green'] as const) {
      expect(questionFiles({ ...request, stage })).toEqual([
        `${base}/${stage}.md`,
        `${base}/domain/core.md`,
        `${base}/domain/tools.md`,
        `${base}/change/cleanup.md`,
      ]);
    }
  });
  it('never sends author hints to reviewers or the merge step', async () => {
    const git = fakeGit();
    for (const stage of ['plan-review', 'red-review', 'code-review', 'merge'] as const) {
      expect(await selfReview(git, { ...request, stage })({})).toEqual({ kind: 'ok', value: [] });
    }
    expect(git.calls).toEqual([]);
  });
  it('loads pinned optional Markdown only and fingerprints the actual question text', async () => {
    const run = async (body: string) =>
      selfReview(
        fakeGit({
          files: {
            [`${SAMPLE_SHA}:${base}/plan.md`]: body,
            [`${SAMPLE_SHA}:${base}/domain/core.md`]: 'Which caller changes?',
          },
        }),
        request,
      )({});
    const first = await run('Which behavior is observable?');
    expect(first).toMatchObject({
      kind: 'ok',
      value: [
        {
          name: 'self-review.md',
          text: `## ${base}/plan.md\n\nWhich behavior is observable?\n\n## ${base}/domain/core.md\n\nWhich caller changes?\n`,
        },
      ],
    });
    expect(await run('Which behavior is observable?')).toEqual(first);
    expect(await run('What changes?')).not.toEqual(first);
    expect(await selfReview(fakeGit(), request)({})).toEqual({ kind: 'ok', value: [] });
  });
});
