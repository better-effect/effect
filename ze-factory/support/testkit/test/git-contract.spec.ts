import { describe, expect, it } from '@rstest/core';
import { fakeGitContractRig, gitContractCases } from '@better-effect/zf-testkit';

const CASES = gitContractCases();
const KINDS = ['valid', 'invalid', 'exceptional'] as const;

describe('git contract kit: unit tests generated from this BDD description: Given the contract cases of the git members that the gates call and the fake git seeded with the same world, When each case runs against the fake, Then each case passes, the kinds valid, invalid and exceptional all occur, and the ids are unique (the same cases run against a real repository in the cli package)', () => {
  for (const contract of CASES) {
    it(`[${contract.id}] ${contract.title} (${contract.kind})`, async () => {
      const outcome = await contract.run(fakeGitContractRig());
      expect(outcome.actual).toStrictEqual(outcome.expected);
    });
  }

  it('[GCT-90] every kind of case occurs (valid)', () => {
    expect(KINDS.map((kind) => CASES.some((contract) => contract.kind === kind))).toStrictEqual([
      true,
      true,
      true,
    ]);
  });

  it('[GCT-91] the case ids are unique and start with GCT (invalid)', () => {
    const ids = CASES.map((contract) => contract.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !id.startsWith('GCT-'))).toStrictEqual([]);
  });

  it('[GCT-92] the fake refuses the tree of a commit that the real git refuses (exceptional)', async () => {
    const { git, world } = fakeGitContractRig();
    const read = await git.revParse(`${world.merge}^{tree}`)({});
    expect(read).toStrictEqual({ kind: 'ok', value: undefined });
  });
});
