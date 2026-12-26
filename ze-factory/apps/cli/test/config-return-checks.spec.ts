import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { returnChecksIn } from '../src/cli-config-return-checks.ts';

const SWITCHES = [
  'publishPlanProof',
  'redGreenTrial',
  'verdictForm',
  'planVocabulary',
  'samePlanFiles',
  'mergeNeedsThreads',
] as const;

const REPO_CONFIG = new URL('../../../config/ze-factory.json', import.meta.url);

function decoded(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

function messageOf(patch: Record<string, unknown>): string {
  const found = decoded(patch);
  return found.kind === 'failure' ? found.error.message : 'ok';
}

describe('config keys of the checks against returns: unit tests generated from this BDD description: Given the text of a config file with or without the keys publishPlanProof, redGreenTrial, verdictForm, planVocabulary, samePlanFiles, mergeNeedsThreads, planRunOnRecord, runTargets and claimChecks, When the start decodes the config, Then a missing key gives no field (CFRC-01), a good value of each key is kept as written (CFRC-02), a switch that is no boolean and an unknown mode are refused by name (CFRC-03), a target list that is no list, is empty or holds a wrong word is refused (CFRC-04), a wrong section and a wrong switch in claimChecks are refused by name (CFRC-05), a root that is no object gives no field and no problem (CFRC-06), and the repository config publishes no proof patch, moves no label by a claim check and only notes a plan run that is missing (CFRC-07)', () => {
  it('[CFRC-01] a config with none of the keys gets none of the fields (valid)', () => {
    const found = decoded({});
    const keys = found.kind === 'ok' ? Object.keys(found.value) : ['failure'];
    const own = [...SWITCHES, 'planRunOnRecord', 'runTargets', 'claimChecks', 'failure'];
    expect(keys.filter((key) => own.includes(key))).toStrictEqual([]);
  });

  it('[CFRC-02] each switch, each mode, a target list and the claim checks are kept as written (valid)', () => {
    const claimChecks = { mainRed: true, buildsOn: false, approvedTests: true };
    const runTargets = ['test', 'format-check', 'tools-process-docs:run'];
    for (const on of [true, false]) {
      const patch = Object.fromEntries(SWITCHES.map((key) => [key, on]));
      const found = decoded({ ...patch, runTargets, claimChecks });
      expect(found.kind === 'ok' ? found.value : undefined).toMatchObject({
        ...patch,
        runTargets,
        claimChecks,
      });
    }
    for (const planRunOnRecord of ['off', 'note', 'refuse']) {
      const found = decoded({ planRunOnRecord });
      expect(found.kind === 'ok' ? found.value.planRunOnRecord : undefined).toBe(planRunOnRecord);
    }
    const empty = decoded({ claimChecks: {} });
    expect(empty.kind === 'ok' ? empty.value.claimChecks : undefined).toStrictEqual({});
  });

  it('[CFRC-03] a switch that is no boolean and an unknown mode are refused by name (invalid)', () => {
    for (const key of SWITCHES) {
      for (const value of ['true', 1, null, {}]) {
        expect(messageOf({ [key]: value })).toBe(`the config file has no valid ${key}`);
      }
    }
    for (const planRunOnRecord of ['on', true, null, '']) {
      expect(messageOf({ planRunOnRecord })).toBe('the config file has no valid planRunOnRecord');
    }
  });

  it('[CFRC-04] a list that is none, an empty list and a wrong target are refused (invalid)', () => {
    for (const runTargets of ['test', [], ['test', 3], [''], ['-x'], ['a:b:c'], ['a b'], [':x']]) {
      expect(messageOf({ runTargets })).toBe('the config file has no valid runTargets');
    }
  });

  it('[CFRC-05] a section that is no object and a switch that is no boolean are refused by name (invalid)', () => {
    expect(messageOf({ claimChecks: true })).toBe('the config file has no valid claimChecks');
    expect(messageOf({ claimChecks: { mainRed: 'yes', buildsOn: 1 } })).toBe(
      'the config file has no valid claimChecks.mainRed, claimChecks.buildsOn',
    );
  });

  it('[CFRC-06] a root that is no object gives no field and no problem (exceptional)', () => {
    const problems: string[] = [];
    expect(returnChecksIn('text', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[CFRC-07] the repository config turns on the proof branch and the checks that only note or read, and leaves off the trial and the check that moves labels (valid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const value = found.kind === 'ok' ? found.value : undefined;
    expect(value).toMatchObject({
      publishPlanProof: true,
      planRunOnRecord: 'note',
      verdictForm: true,
      planVocabulary: true,
      samePlanFiles: true,
      mergeNeedsThreads: true,
      claimChecks: { mainRed: true, buildsOn: true, approvedTests: false },
    });
    expect(value?.redGreenTrial).toBeUndefined();
    expect(value?.runTargets).toContain('tools-process-docs:run');
  });
});
