import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import { TRACKER_CONCERNS, TRACKER_METHODS } from '@better-effect/zf-ports';
import { fakeContractRig, fakeTracker, trackerContractList } from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const KINDS = ['valid', 'invalid', 'exceptional'] as const;
const FAKE_EXTRAS = [
  'calls',
  'failNext',
  'before',
  'commentsOf',
  'labelsOf',
  'refs',
  'dependenciesOf',
  'issueOf',
  'pullOf',
  'pullLabelsOf',
  'statuses',
  'addComment',
  'setLabels',
];

const CASES = trackerContractList();

describe('tracker contract kit: unit tests generated from this BDD description: Given the contract cases of the four tracker ports and the fake tracker as the implementation, When each case runs against a fresh fake, Then each valid, invalid and exceptional case passes, every port has all three kinds, and the method lists stay a partition of TrackerPort', () => {
  for (const contract of CASES) {
    it(`[${contract.id}] ${contract.concern}: ${contract.title} (${contract.kind})`, async () => {
      const outcome = await contract.run(fakeContractRig(fakeClock({ now: START })));
      expect(outcome.actual).toStrictEqual(outcome.expected);
    });
  }

  it('[ADTK-90] every port has at least one valid, one invalid and one exceptional case (valid)', () => {
    for (const concern of Object.keys(TRACKER_CONCERNS)) {
      const cases = CASES.filter((contract) => contract.concern === concern);
      expect(KINDS.map((kind) => cases.some((contract) => contract.kind === kind))).toStrictEqual([
        true,
        true,
        true,
      ]);
    }
  });

  it('[ADTK-91] the case ids are unique and each id starts with ADTK (invalid)', () => {
    const ids = CASES.map((contract) => contract.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !id.startsWith('ADTK-'))).toStrictEqual([]);
  });

  it('[ADTK-92] the suites exist for exactly the four concerns of TrackerPort (valid)', () => {
    expect([...new Set(CASES.map((contract) => contract.concern))].toSorted()).toStrictEqual(
      Object.keys(TRACKER_CONCERNS).toSorted(),
    );
  });

  it('[ADTK-93] the fake tracker holds every method of TrackerPort once and no method that no concern lists (exceptional)', () => {
    const fake = fakeTracker({ repository: 'octo/repo', login: 'octo' }, fakeClock({ now: START }));
    const methods = Object.keys(fake).filter((key) => !FAKE_EXTRAS.includes(key));
    const listed = Object.values(TRACKER_CONCERNS).flat();
    expect(methods.toSorted()).toStrictEqual([...listed].toSorted());
    expect(methods.toSorted()).toStrictEqual(Object.keys(TRACKER_METHODS).toSorted());
  });
});
