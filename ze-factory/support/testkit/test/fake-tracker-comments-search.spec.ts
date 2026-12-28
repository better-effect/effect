import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, fakeTracker, sampleIssue, samplePull } from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SEED = { repository: SAMPLE_REPOSITORY, login: 'octo' };

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

function clock(): ReturnType<typeof fakeClock> {
  return fakeClock({ now: START });
}

function sampleComment(id: number, body: string): TrackerComment {
  const at = '2026-12-18T09:00:00Z';
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

function titles(found: readonly { readonly title: string }[]): readonly string[] {
  return found.map((issue) => issue.title);
}

describe('fake tracker comments and search: unit tests generated from this BDD description: Given the fake tracker of the test kit, When it answers pullComments and search, Then pullComments shows the comments that were posted on the pull (ADFK-52 to ADFK-54) and search follows the query that the file-issue duplicate check sends (ADFK-55 to ADFK-59)', () => {
  it('[ADFK-52] a comment posted on a pull is listed by pullComments with its id and body, next to the seeded review comments (valid)', async () => {
    const seeded = sampleComment(1, 'inline note');
    const tracker = fakeTracker(
      { ...SEED, pulls: [samplePull(9, { reviewComments: [seeded] })] },
      clock(),
    );
    const posted = await value(tracker.postComment(9, 'VERDICT: APPROVED'));
    const listed = await value(tracker.pullComments(9));
    expect(listed.map((comment) => [comment.id, comment.body])).toStrictEqual([
      [1, 'inline note'],
      [posted.id, 'VERDICT: APPROVED'],
    ]);
  });

  it('[ADFK-53] pullComments and comments(pr) show the same posted comment and a deleted comment is gone from both (valid)', async () => {
    const tracker = fakeTracker({ ...SEED, pulls: [samplePull(9)] }, clock());
    const posted = await value(tracker.postComment(9, 'marker'));
    expect((await value(tracker.pullComments(9))).map((c) => c.id)).toStrictEqual([posted.id]);
    expect((await value(tracker.comments(9))).map((c) => c.id)).toStrictEqual([posted.id]);
    await value(tracker.deleteComment(posted.id));
    expect(await value(tracker.pullComments(9))).toStrictEqual([]);
  });

  it('[ADFK-54] a comment that is both seeded as a review comment and in the comment list shows once, and an unknown pull is not found (exceptional)', async () => {
    const same = sampleComment(5, 'twice');
    const tracker = fakeTracker(
      { ...SEED, pulls: [samplePull(9, { reviewComments: [same] })], comments: { 9: [same] } },
      clock(),
    );
    expect(await value(tracker.pullComments(9))).toHaveLength(1);
    const lost = await tracker.pullComments(77)({});
    expect(lost.kind).toBe('failure');
  });

  it('[ADFK-55] search finds an open issue by the quoted title with in:title is:open, with another case and inside a longer title (valid)', async () => {
    const tracker = fakeTracker(
      { ...SEED, issues: [sampleIssue({ number: 3, title: 'Flaky gate in heavy queue now' })] },
      clock(),
    );
    const found = await value(tracker.search('"flaky gate in heavy queue" in:title is:open'));
    expect(titles(found)).toStrictEqual(['Flaky gate in heavy queue now']);
  });

  it('[ADFK-56] search never returns a closed issue (invalid)', async () => {
    const tracker = fakeTracker(
      {
        ...SEED,
        issues: [
          sampleIssue({ number: 3, title: 'same title', state: 'closed' }),
          sampleIssue({ number: 4, title: 'same title', state: 'open' }),
        ],
      },
      clock(),
    );
    const found = await value(tracker.search('"same title" in:title is:open'));
    expect(found.map((issue) => issue.number)).toStrictEqual([4]);
  });

  it('[ADFK-57] search looks into the body only when in:body is asked, and in:title,body looks into both (valid)', async () => {
    const tracker = fakeTracker(
      {
        ...SEED,
        issues: [
          sampleIssue({ number: 3, title: 'one', body: 'the needle is here' }),
          sampleIssue({ number: 4, title: 'needle two', body: 'none' }),
        ],
      },
      clock(),
    );
    expect((await value(tracker.search('needle'))).map((i) => i.number)).toStrictEqual([4]);
    expect((await value(tracker.search('needle in:body'))).map((i) => i.number)).toStrictEqual([3]);
    expect(
      (await value(tracker.search('needle in:title,body'))).map((i) => i.number),
    ).toStrictEqual([3, 4]);
  });

  it('[ADFK-58] search keeps the plain text query of older tests, supports label: and gives at most 20 rows (valid)', async () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      sampleIssue({ number: index + 1, title: `item ${String(index)}`, labels: ['kind:bug'] }),
    );
    const tracker = fakeTracker(
      { ...SEED, issues: [...many, sampleIssue({ number: 90, title: 'other thing', labels: [] })] },
      clock(),
    );
    expect(titles(await value(tracker.search('other')))).toStrictEqual(['other thing']);
    expect(await value(tracker.search('item label:kind:bug'))).toHaveLength(20);
    expect(await value(tracker.search('item label:missing'))).toStrictEqual([]);
  });

  it('[ADFK-59] a title that holds a quote or has no match gives no row, and the answer holds number, title, state and labels (exceptional)', async () => {
    const tracker = fakeTracker(
      { ...SEED, issues: [sampleIssue({ number: 3, title: 'fix "x"', labels: ['a'] })] },
      clock(),
    );
    expect(await value(tracker.search('"nothing here" in:title is:open'))).toStrictEqual([]);
    expect(await value(tracker.search('fix'))).toStrictEqual([
      { number: 3, title: 'fix "x"', state: 'open', labels: ['a'] },
    ]);
  });
});
