import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_TUNING } from '@better-effect/zf-model';
import type { StateError, DirectorState, SlotRecord } from '@better-effect/zf-model';
import { createStopMemory } from '../../src/stop-ports.ts';
import type { StopMemory, StopPorts } from '../../src/stop-ports.ts';
import type { BeatHandle } from '@better-effect/zf-claims';
import type { EndInput } from '@better-effect/zf-sessions';
import type { EndLineInput, EndLineResult } from '@better-effect/zf-team-log';
import type { Abortable, FinishInput, FinishOutcome, RunControls } from '../../src/steps.ts';
import { rig } from '@better-effect/zf-claims/testkit';
import type { Rig, RigSeed } from '@better-effect/zf-claims/testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  fakeSignals,
  SAMPLE_ISSUE,
  SAMPLE_SWEEP_LOG,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeSignals } from '@better-effect/zf-testkit';

export interface StopRig extends Rig {
  readonly core: FakeSessionHost;
  readonly signals: FakeSignals;
  readonly memory: StopMemory;
  readonly ports: StopPorts;
  readonly finished: FinishInput[];
  readonly sessionEnds: EndInput[];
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
    session: { state: 'used', clearedAt: null, startedIn: null, lastTryAt: null },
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
  const core = fakeSessionHost({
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
  const sessionEnds: EndInput[] = [];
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
    end: (input) =>
      op<{ errors: StateError }>('fake-end')(async () => {
        sessionEnds.push(input);
        return Promise.resolve('ended' as const);
      }),
    endLine: (input) =>
      op<{ errors: StateError }>('fake-end-line')(async () => {
        ended.push(input);
        return Promise.resolve(behaviour.endLine);
      }),
    memory,
    breakers: DEFAULT_TUNING.breakers,
    slotInRow: 3,
    markerHeads: ['CLAIM', 'RELEASED'],
  };
  const runs: RunControls = {
    abortOf: (slot): Abortable => ({
      abort: () => {
        aborted.push(slot);
      },
    }),
    beatOf: (slot): BeatHandle => ({
      beatNow: () => op('fake-beat')(async () => Promise.resolve({ kind: 'stopped' as const })),
      hold: (work) => work,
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
    sessionEnds,
    ended,
    aborted,
    beatsStopped,
    runs,
    behaviour,
  };
}

export { SAMPLE_ISSUE };
