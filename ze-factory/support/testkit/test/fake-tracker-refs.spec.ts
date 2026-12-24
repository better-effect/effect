import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, fakeTracker } from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SEED = { repository: SAMPLE_REPOSITORY, login: 'octo' };

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

function clock(): ReturnType<typeof fakeClock> {
  return fakeClock({ now: START });
}

describe('fake tracker claim refs: unit tests generated from this BDD description: Given the fake tracker of the test kit, When it lists and changes claim refs, Then claim refs come back in the full refs/heads form as the real one lists them, a short ref and its full form are one ref, and refs outside refs/heads/claim/ are never listed (ADFK-48 to ADFK-51)', () => {
  it('[ADFK-48] claimRefs lists a ref that was created short and a ref that was created full in the full form (valid)', async () => {
    const tracker = fakeTracker(SEED, clock());
    await value(tracker.createRef('claim/plan-1', 'sha'));
    await value(tracker.createRef('refs/heads/claim/red-2', 'sha'));
    expect(await value(tracker.claimRefs())).toStrictEqual([
      'refs/heads/claim/plan-1',
      'refs/heads/claim/red-2',
    ]);
  });

  it('[ADFK-49] a short ref and its full form are one ref: the second create answers exists and one delete removes it (valid)', async () => {
    const tracker = fakeTracker(SEED, clock());
    expect(await value(tracker.createRef('claim/plan-1', 'sha'))).toBe('created');
    expect(await value(tracker.createRef('refs/heads/claim/plan-1', 'sha'))).toBe('exists');
    expect(await value(tracker.deleteRef('refs/heads/claim/plan-1'))).toBe('deleted');
    expect(await value(tracker.deleteRef('claim/plan-1'))).toBe('gone');
    expect(await value(tracker.claimRefs())).toStrictEqual([]);
  });

  it('[ADFK-50] a seeded short ref is listed in the full form and refs() keeps the spelling that was given (valid)', async () => {
    const tracker = fakeTracker({ ...SEED, refs: ['claim/job-sweep', 'feature/x'] }, clock());
    expect(await value(tracker.claimRefs())).toStrictEqual(['refs/heads/claim/job-sweep']);
    expect(tracker.refs()).toStrictEqual(['claim/job-sweep', 'feature/x']);
  });

  it('[ADFK-51] a ref outside refs/heads/claim/ is never listed, also when its name holds claim/ deeper or lives outside heads (invalid)', async () => {
    const tracker = fakeTracker(SEED, clock());
    await value(tracker.createRef('feature/claim/x', 'sha'));
    await value(tracker.createRef('refs/tags/claim/v1', 'sha'));
    expect(await value(tracker.claimRefs())).toStrictEqual([]);
  });
});
