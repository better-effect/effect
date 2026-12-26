import { describe, expect, it } from '@rstest/core';
import type { CandidatePorts } from '@better-effect/zf-claims';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE, sampleConfig, sampleKnowledge } from '@better-effect/zf-testkit';
import { candidatePortsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;

function portsOf(config: ReturnType<typeof sampleConfig>): CandidatePorts {
  const base = testDeps({ git: { commonDir: COMMON_DIR }, plan: { config } });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  return candidatePortsOf(c);
}

function noDecisionOf(config: ReturnType<typeof sampleConfig>): readonly string[] | undefined {
  return portsOf(config).noDecision;
}

describe('wiring no decision: unit tests generated from this BDD description: Given a director config with decide.excludedModels, When the director builds the candidate ports, Then the ports carry the excluded models, an empty list for the default, and the list in its order (ADWN-01 to ADWN-03); When the config holds or lacks claimWalk.freshReads, Then the ports carry that cap or the default (ADWN-04); When it holds or lacks decide.unstaffedMinutes, Then the ports carry that time or 0 (ADWN-05); When it holds or lacks flow, stall and stageViews, Then the ports carry each key that is there and no other (ADWN-06); When it holds or lacks claimWalk.findPull, Then the ports carry the switch or off, and claimWalk.warmWidth reaches them as written or not at all (ADWN-07, ADWN-08); When it holds or lacks claimWalk.listSlots, Then the ports carry the switch or off (ADWN-09); When it holds or lacks claimWalk.writeWidth, laneWaitSeconds and shareNewWork, Then the ports carry them, the wait in milliseconds, or off (ADWN-10); When it holds or lacks claimChecks, Then the ports carry it as written or not at all (ADWN-11)', () => {
  it('[ADWN-01] the default config gives an empty list (valid)', () => {
    expect(noDecisionOf(sampleConfig())).toStrictEqual([]);
  });

  it('[ADWN-02] a config with a model gives that list (valid)', () => {
    expect(
      noDecisionOf(
        sampleConfig({
          decide: { excludedModels: ['claude-haiku-5-5'], questionsToQuorum: false },
        }),
      ),
    ).toStrictEqual(['claude-haiku-5-5']);
  });

  it('[ADWN-03] a config with several models keeps their order (exceptional)', () => {
    expect(
      noDecisionOf(
        sampleConfig({
          decide: { excludedModels: ['b-1', 'a-1', 'c-1'], questionsToQuorum: false },
        }),
      ),
    ).toStrictEqual(['b-1', 'a-1', 'c-1']);
  });

  it('[ADWN-04] the cap of new snapshot reads comes from the config, and a config without it gives 40 (valid, exceptional)', () => {
    expect(portsOf(sampleConfig({ claimWalk: { freshReads: 7 } })).freshReads).toBe(7);
    expect(portsOf(sampleConfig()).freshReads).toBe(40);
  });

  it('[ADWN-05] the time of the event decide-unstaffed comes from the config, and a config without it gives 0 (valid, exceptional)', () => {
    const decide = { excludedModels: [], questionsToQuorum: false, unstaffedMinutes: 30 };
    expect(portsOf(sampleConfig({ decide })).unstaffedMinutes).toBe(30);
    expect(portsOf(sampleConfig()).unstaffedMinutes).toBe(0);
  });

  it('[ADWN-06] the flow, the stall and the stageViews keys reach the ports, and a config without them gives none (valid, exceptional)', () => {
    const flow = { maxOpenPrs: 15, softOpenPrs: 10, planBuffer: 10 };
    const stall = { afterMinutes: 10, maxRuns: 2 };
    const stageViews = { perPass: 0 };
    const given = { flow, stall, stageViews };
    expect(portsOf(sampleConfig(given))).toMatchObject(given);
    const { flow: noFlow, stall: noStall, ...bare } = sampleConfig();
    expect([noFlow, noStall]).toStrictEqual([undefined, undefined]);
    expect(portsOf(bare)).not.toHaveProperty('stall');
    expect(portsOf(bare)).not.toHaveProperty('flow');
    expect(portsOf(bare)).not.toHaveProperty('stageViews');
  });

  it('[ADWN-08] claimWalk.warmWidth reaches the ports, and a config without it leaves it out (valid, exceptional)', () => {
    const on = sampleConfig({ claimWalk: { freshReads: 7, warmWidth: 25 } });
    expect(portsOf(on).warmWidth).toBe(25);
    expect('warmWidth' in portsOf(sampleConfig())).toBe(false);
  });

  it('[ADWN-10] the width of the claim writes, the wait and the share reach the ports, and a config without them gives off (valid, exceptional)', () => {
    const claimWalk = { freshReads: 7, writeWidth: 3, laneWaitSeconds: 60, shareNewWork: true };
    expect(portsOf(sampleConfig({ claimWalk }))).toMatchObject({
      writeWidth: 3,
      laneWaitMs: 60_000,
      shareNewWork: true,
    });
    expect(portsOf(sampleConfig())).toMatchObject({
      writeWidth: 0,
      laneWaitMs: 0,
      shareNewWork: false,
    });
  });

  it('[ADWN-09] the switch claimWalk.listSlots reaches the ports, and a config without it gives off (valid, exceptional)', () => {
    expect(portsOf(sampleConfig({ claimWalk: { freshReads: 7, listSlots: true } })).listSlots).toBe(
      true,
    );
    expect(portsOf(sampleConfig()).listSlots).toBe(false);
  });

  it('[ADWN-07] the switch claimWalk.findPull reaches the ports, and a config without it gives off (valid, exceptional)', () => {
    expect(portsOf(sampleConfig({ claimWalk: { freshReads: 7, findPull: true } })).findPull).toBe(
      true,
    );
    expect(portsOf(sampleConfig()).findPull).toBe(false);
  });

  it('[ADWN-11] claimChecks reaches the ports as written, and a config without it leaves it out (valid, exceptional)', () => {
    const claimChecks = { mainRed: true, buildsOn: false };
    expect(portsOf(sampleConfig({ claimChecks })).claimChecks).toStrictEqual(claimChecks);
    expect('claimChecks' in portsOf(sampleConfig())).toBe(false);
  });
});
