import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '../../../agent-director/src/errors.ts';
import type { DirectorState, SlotRecord } from '../../../agent-director/src/model.ts';
import { createStopMemory } from '../../../agent-director/src/stop.ts';
import type { StopMemory, StopPorts } from '../../../agent-director/src/stop.ts';
import type { BeatHandle } from '../../../agent-director/src/claim-types.ts';
import type { ClearInput } from '../../../agent-director/src/session-types.ts';
import type { EndLineInput, EndLineResult } from '../../../agent-director/src/sweep-lines.ts';
import type {
  Abortable,
  FinishInput,
  FinishOutcome,
  RunControls,
} from '../../../agent-director/src/steps.ts';
import { rig } from './claim-rig.ts';
import type { Rig, RigSeed } from './claim-rig.ts';
import { fakeCore } from './fake-core.ts';
import type { FakeCore } from './fake-core.ts';
import { fakeSignals } from './fake-runtime.ts';
import type { FakeSignals } from './fake-runtime.ts';
import {
  SAMPLE_ISSUE,
  SAMPLE_SWEEP_LOG,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from './fixtures.ts';

export interface StopRig extends Rig {
  readonly core: FakeCore;
  readonly signals: FakeSignals;
  readonly memory: StopMemory;
  readonly ports: StopPorts;
  readonly finished: FinishInput[];
  readonly cleared: ClearInput[];
  readonly ended: EndLineInput[];
  readonly aborted: string[];
  readonly beatsStopped: string[];
  readonly runs: RunControls;
  readonly behaviour: { stuck: boolean; endLine: EndLineResult };
}

export interface StopSeed extends RigSeed {
  readonly slots?: readonly SlotRecord[];
  readonly patch?: Partial<DirectorState>;
  readonly working?: boolean;
}

export function runningSlot(
  name: string,
  issue: number,
  patch: Partial<SlotRecord> = {},
): SlotRecord {
  return sampleSlot({
    slot: name,
    agentId: `octo/mbp/${name}`,
    phase: 'running',
    run: sampleRun({
      issue,
      runId: `octo/mbp/${name}@20261218T100000Z`,
      claimRef: `claim/red-${String(issue)}`,
    }),
    ...patch,
  });
}

export function stopRig(seed: StopSeed = {}): StopRig {
  const slots = seed.slots ?? [runningSlot('mbp-worker-1', 7)];
  const state = sampleState({ slots: [...slots], ...seed.patch });
  const base = rig({
    ...seed,
    state,
    issues: seed.issues ?? [
      sampleIssue({ number: SAMPLE_SWEEP_LOG, labels: ['kind:tracking'], body: 'sweep log' }),
    ],
  });
  const core = fakeCore({
    agents: slots.map((slot) => ({
      name: slot.slot,
      address: slot.terminal?.address ?? 't1',
      kind: 'claude',
      status: seed.working === true ? ('working' as const) : ('idle' as const),
      turn: 0,
    })),
  });
  const signals = fakeSignals();
  const memory = createStopMemory();
  const finished: FinishInput[] = [];
  const cleared: ClearInput[] = [];
  const ended: EndLineInput[] = [];
  const aborted: string[] = [];
  const beatsStopped: string[] = [];
  const posted: EndLineResult = { kind: 'posted', id: 1 };
  const behaviour = { stuck: false, endLine: posted };
  const finish = (input: FinishInput): Op<FinishOutcome, StateError> =>
    op<{ errors: StateError }>('fake-finish')(async (ctx) => {
      finished.push(input);
      if (behaviour.stuck) return { kind: 'retry-later', summary: undefined };
      await ctx.use(
        base.cell.update((current) => ({
          ...current,
          slots: current.slots.map((each) =>
            each.slot === input.slot ? { ...each, run: null, phase: 'free' } : each,
          ),
        })),
      );
      return { kind: 'freed', summary: undefined };
    });
  const ports: StopPorts = {
    ...base.ports,
    core,
    store: base.files.state,
    stopFile: base.files.stop,
    signals,
    finish,
    clear: (input) =>
      op<{ errors: StateError }>('fake-clear')(async () => {
        cleared.push(input);
        return Promise.resolve('cleared' as const);
      }),
    endLine: (input) =>
      op<{ errors: StateError }>('fake-end-line')(async () => {
        ended.push(input);
        return Promise.resolve(behaviour.endLine);
      }),
    memory,
  };
  const runs: RunControls = {
    abortOf: (slot): Abortable => ({
      abort: () => {
        aborted.push(slot);
      },
    }),
    beatOf: (slot): BeatHandle => ({
      beatNow: () => op('fake-beat')(async () => Promise.resolve({ kind: 'stopped' as const })),
      ownership: () => 'verified',
      stop: () => {
        beatsStopped.push(slot);
      },
    }),
  };
  return {
    ...base,
    core,
    signals,
    memory,
    ports,
    finished,
    cleared,
    ended,
    aborted,
    beatsStopped,
    runs,
    behaviour,
  };
}

export { SAMPLE_ISSUE };
