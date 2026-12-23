import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, fakeTracker, samplePull } from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SEED = { repository: SAMPLE_REPOSITORY, login: 'octo' };
const FORK = 'outsider/fork';

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

function clock(): ReturnType<typeof fakeClock> {
  return fakeClock({ now: START });
}

describe('fake tracker fork pulls: unit tests generated from this BDD description: Given the fake tracker of the test kit with pulls of a fork and of an untrusted author, When it answers openPullOf and endedPullOf, Then a fork or untrusted pull never counts as the own pull of a branch, as in the real adapter (ADFK-60 to ADFK-64)', () => {
  it('[ADFK-60] openPullOf skips a fork pull on the branch and finds the own pull (valid)', async () => {
    const tracker = fakeTracker(
      {
        ...SEED,
        pulls: [
          samplePull(5, { branch: 'issue-3', headRepository: FORK }),
          samplePull(6, { branch: 'issue-3' }),
        ],
      },
      clock(),
    );
    expect(await value(tracker.openPullOf('issue-3'))).toBe(6);
  });

  it('[ADFK-61] a branch with only an open fork pull has no open own pull (invalid)', async () => {
    const tracker = fakeTracker(
      { ...SEED, pulls: [samplePull(5, { branch: 'issue-3', headRepository: FORK })] },
      clock(),
    );
    expect(await value(tracker.openPullOf('issue-3'))).toBeUndefined();
  });

  it('[ADFK-62] endedPullOf answers nothing for a closed fork pull and for a closed pull of an untrusted author (invalid)', async () => {
    const fork = samplePull(5, { branch: 'issue-3', headRepository: FORK, state: 'closed' });
    const untrusted = samplePull(6, { branch: 'issue-4', state: 'closed', trusted: false });
    const tracker = fakeTracker({ ...SEED, pulls: [fork, untrusted] }, clock());
    expect(await value(tracker.endedPullOf('issue-3'))).toBeUndefined();
    expect(await value(tracker.endedPullOf('issue-4'))).toBeUndefined();
  });

  it('[ADFK-63] endedPullOf answers the newest trusted own pull with crossRepository false, also when a fork pull is newer (valid)', async () => {
    const tracker = fakeTracker(
      {
        ...SEED,
        pulls: [
          samplePull(5, { branch: 'issue-3', state: 'merged', mergedAt: 'm', closedAt: 'c' }),
          samplePull(8, { branch: 'issue-3', headRepository: FORK, state: 'closed' }),
        ],
      },
      clock(),
    );
    expect(await value(tracker.endedPullOf('issue-3'))).toStrictEqual({
      number: 5,
      state: 'merged',
      closedAt: 'c',
      mergedAt: 'm',
      headRepository: SAMPLE_REPOSITORY,
      crossRepository: false,
    });
  });

  it('[ADFK-64] the own repository matches without regard to case, and an open own pull hides the ended pull (exceptional)', async () => {
    const tracker = fakeTracker(
      {
        ...SEED,
        pulls: [
          samplePull(5, { branch: 'issue-3', headRepository: SAMPLE_REPOSITORY.toUpperCase() }),
          samplePull(4, { branch: 'issue-3', state: 'closed' }),
        ],
      },
      clock(),
    );
    expect(await value(tracker.openPullOf('issue-3'))).toBe(5);
    expect(await value(tracker.endedPullOf('issue-3'))).toBeUndefined();
  });
});
