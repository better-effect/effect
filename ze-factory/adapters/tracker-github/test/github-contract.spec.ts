import { afterAll, describe, expect, it } from '@rstest/core';
import { TRACKER_CONCERNS } from '@better-effect/zf-ports';
import { trackerContractList } from '@better-effect/zf-testkit';
import { githubContractRig } from './github-rig.ts';
import type { GithubRig } from './github-rig.ts';

const rigs: GithubRig[] = [];

function freshRig(): GithubRig {
  const rig = githubContractRig();
  rigs.push(rig);
  return rig;
}

const CASES = trackerContractList();

describe('github tracker on the contract kit: unit tests generated from this BDD description: Given the four split github ports composed by trackerPort on an in-memory gh that answers the calls of the ports and never starts the real gh, When each case of the tracker contract kit runs against a fresh rig, Then each valid, invalid and exceptional case of the issue, claim ref, pull request and merge queue ports passes as it passes on the fake tracker', () => {
  afterAll(() => {
    for (const rig of rigs) rig.dispose();
  });

  for (const contract of CASES) {
    it(`[${contract.id}] ${contract.concern}: ${contract.title} (${contract.kind})`, async () => {
      const outcome = await contract.run(freshRig());
      expect(outcome.actual).toStrictEqual(outcome.expected);
    });
  }

  it('[ADTG-10] the rig runs at least one case of each of the four ports (valid)', () => {
    expect(
      Object.keys(TRACKER_CONCERNS).map(
        (concern) => CASES.filter((contract) => contract.concern === concern).length > 0,
      ),
    ).toStrictEqual([true, true, true, true]);
  });
});
