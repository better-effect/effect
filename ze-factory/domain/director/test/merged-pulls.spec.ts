import { fakeClock, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeTracker, samplePull, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { mergedPartOf, mergedRuleOf } from '../src/merged-pulls.ts';

const BRANCH = 'issue-7';
const AT = '2026-12-20T10:00:00Z';

type Pull = ReturnType<typeof samplePull>;

function trackerOf(pulls: readonly Pull[]): ReturnType<typeof fakeTracker> {
  return fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', pulls },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

async function valueOf<A>(operation: Op<A>): Promise<A | undefined> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : undefined;
}

describe('pull request signal of the cleanup: unit tests generated from this BDD description: Given the branch of a worktree, When the cleanup asks the tracker for its pull request, Then a merged one gives its number and time (ADMP-01), a closed or an open one is not merged and no pull request is none (ADMP-02), a failed read is unread and never a yes (ADMP-03), one pass asks once for each branch (ADMP-04), and the key cleanup.removeMerged is on by default and gives no rule and no tracker when it is off (ADMP-05)', () => {
  it('[ADMP-01] a merged pull request gives its number and the time of the merge (valid)', async () => {
    const merged = samplePull(9, { branch: BRANCH, state: 'merged', mergedAt: AT, closedAt: AT });
    expect(await valueOf(mergedRuleOf(trackerOf([merged])).pullOf(BRANCH))).toStrictEqual({
      kind: 'merged',
      number: 9,
      mergedAt: AT,
    });
  });

  it('[ADMP-02] a closed and an open pull request are not merged, and a branch with none says so (invalid)', async () => {
    const closed = samplePull(9, { branch: BRANCH, state: 'closed', closedAt: AT });
    const open = samplePull(9, { branch: BRANCH });
    for (const pull of [closed, open]) {
      expect(await valueOf(mergedRuleOf(trackerOf([pull])).pullOf(BRANCH))).toStrictEqual({
        kind: 'not-merged',
      });
    }
    expect(await valueOf(mergedRuleOf(trackerOf([])).pullOf(BRANCH))).toStrictEqual({
      kind: 'none',
    });
  });

  it.each(['endedPullOf', 'openPullOf'] as const)(
    '[ADMP-03] a failed read with %s is unread (exceptional)',
    async (method) => {
      const tracker = trackerOf([]);
      tracker.failNext(method, 'outage');
      expect(await valueOf(mergedRuleOf(tracker).pullOf(BRANCH))).toStrictEqual({ kind: 'unread' });
    },
  );

  it('[ADMP-04] one rule asks the tracker once for a branch (valid)', async () => {
    const tracker = trackerOf([]);
    const rule = mergedRuleOf(tracker);
    await valueOf(rule.pullOf(BRANCH));
    await valueOf(rule.pullOf(BRANCH));
    expect(tracker.calls.filter((call) => call.method === 'endedPullOf')).toHaveLength(1);
  });

  it('[ADMP-05] a config with no key gives the rule, and the key off gives none and makes no tracker (valid, invalid)', () => {
    let made = 0;
    const make = (): ReturnType<typeof fakeTracker> => {
      made += 1;
      return trackerOf([]);
    };
    expect(mergedPartOf({}, make).merged).toBeDefined();
    expect(mergedPartOf({ cleanup: { removeMerged: false } }, make)).toStrictEqual({});
    expect(made).toBe(1);
  });
});
