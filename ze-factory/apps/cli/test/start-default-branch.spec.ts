import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { sampleConfig } from '@better-effect/zf-testkit';
import { REPLIES, STUB_RUN, started } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

function planOf(found: Started) {
  const end = found.result.kind === 'ok' ? found.result.value : unreachable('expected ok');
  return end.kind === 'go' ? end.plan : unreachable('expected go');
}

const reads = (text: string | undefined) => (repository: string) =>
  op('read-default-branch-of-the-test')(async () =>
    Promise.resolve(repository === 'better-effect/effect' ? text : undefined),
  );

describe('default branch of the start: unit tests generated from this BDD description: Given a start that reads the default branch of the repository after the repository file, When the start goes, Then the plan holds the branch that was read and each git port of the start gets it with the git times of the config (ADSB-01), a start whose reader gives nothing or a bad name has a plan with no default branch and the git times only (ADSB-02), and a start with no reader runs as before (ADSB-03)', () => {
  it('[ADSB-01] a branch that was read is in the plan and in the extras of the git port of the checks (valid)', async () => {
    const found = await started(STUB_RUN, [...REPLIES, 'go'], { defaultBranch: reads('trunk') });
    expect(planOf(found).defaultBranch).toBe('trunk');
    expect(found.extras.length).toBeGreaterThan(0);
    for (const extras of found.extras.slice(0, 1)) {
      expect(extras).toStrictEqual({ times: sampleConfig().git, defaultBranch: 'trunk' });
    }
  });

  it('[ADSB-02] a reader that gives nothing or a bad name leaves the plan with no default branch (invalid, exceptional)', async () => {
    for (const text of [undefined, 'bad branch name', '']) {
      const found = await started(STUB_RUN, [...REPLIES, 'go'], { defaultBranch: reads(text) });
      const plan = planOf(found);
      expect('defaultBranch' in plan).toBe(false);
      expect(found.extras[0]).toStrictEqual({ times: sampleConfig().git });
    }
  });

  it('[ADSB-03] a start with no reader has no default branch and still passes the git times (valid)', async () => {
    const found = await started(STUB_RUN, [...REPLIES, 'go']);
    expect('defaultBranch' in planOf(found)).toBe(false);
    expect(found.extras[0]).toStrictEqual({ times: sampleConfig().git });
  });
});
