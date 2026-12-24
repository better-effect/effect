import { describe, expect, it } from '@rstest/core';
import {
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_RUN,
  SAMPLE_SLOT,
} from '@better-effect/zf-testkit';
import { launchMemory } from '../src/launch-kit.ts';
import { forgetEndedRuns } from '../src/launch-memory.ts';
import { sessionRig, SERVER } from '../src/testkit/session-kit.ts';
import type { Rig } from '../src/testkit/session-kit.ts';

const OLD = 'octo/mbp/mbp-worker-1@20261201T100000Z';

function rigOf(withRun: boolean): Rig {
  return sessionRig({
    state: sampleState({
      slots: [
        sampleSlot({
          phase: 'ordered',
          session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
          run: withRun ? sampleRun() : null,
        }),
      ],
    }),
    core: { coreId: SERVER },
  });
}

describe('launch memory: unit tests generated from this BDD description: Given the maps of the launch that gain a key for every run, When the gate runs, Then the keys of runs that no slot holds any more are dropped from every map that is keyed by a run, the keys of the run that a slot holds are kept, the follow-up keys of the form run id, bar and proof go with their run, a key of a slot name is kept, and an empty memory stays empty', () => {
  it('[ADLM-01] the keys of an ended run go from every map and the keys of the live run stay (valid)', () => {
    const rig = rigOf(true);
    const memory = launchMemory();
    for (const id of [OLD, SAMPLE_RUN]) {
      memory.firstTry.set(id, 1);
      memory.blockedSince.set(id, 1);
      memory.starts.set(id, 1);
      memory.startWhy.set(id, 'why');
      memory.refunds.set(id, 1);
      memory.turnAtSend.set(id, 1);
      memory.followSends.set(`${id}|proof`, 1);
    }
    const dropped = forgetEndedRuns(rig.deps, memory);
    expect(dropped).toBe(7);
    expect([...memory.firstTry.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.starts.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.startWhy.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.refunds.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.turnAtSend.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.blockedSince.keys()]).toStrictEqual([SAMPLE_RUN]);
    expect([...memory.followSends.keys()]).toStrictEqual([`${SAMPLE_RUN}|proof`]);
  });

  it('[ADLM-02] a slot with no run keeps the keys that are named by the slot and drops the keys of every run (exceptional)', () => {
    const rig = rigOf(false);
    const memory = launchMemory();
    memory.blockedSince.set(SAMPLE_SLOT, 1);
    memory.blockedSince.set(SAMPLE_RUN, 1);
    memory.starts.set(SAMPLE_RUN, 2);
    expect(forgetEndedRuns(rig.deps, memory)).toBe(2);
    expect([...memory.blockedSince.keys()]).toStrictEqual([SAMPLE_SLOT]);
    expect(memory.starts.size).toBe(0);
  });

  it('[ADLM-03] an empty memory stays empty and the maps that are not keyed by a run are not touched (invalid)', () => {
    const rig = rigOf(true);
    const memory = launchMemory();
    expect(forgetEndedRuns(rig.deps, memory)).toBe(0);
    memory.launchKeys.set('another-slot', 'key');
    memory.warmOutcomes.set(OLD, { kind: 'waiting', why: 'warm' });
    expect(forgetEndedRuns(rig.deps, memory)).toBe(0);
    expect(memory.launchKeys.size).toBe(1);
    expect(memory.warmOutcomes.size).toBe(1);
  });
});
