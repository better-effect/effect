import { err, ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '../../../agent-director/src/errors.ts';
import type { StateError } from '../../../agent-director/src/errors.ts';
import { jobMemory } from '../../../agent-director/src/jobs.ts';
import type { JobMemory, JobPorts, PassView } from '../../../agent-director/src/jobs.ts';
import type { JobConfig } from '../../../agent-director/src/job-order.ts';
import { isoOf } from '../../../agent-director/src/model.ts';
import type { SendOutcome } from '../../../agent-director/src/launch-types.ts';
import type { ClearOutcome } from '../../../agent-director/src/session-types.ts';
import { patchSlot } from '../../../agent-director/src/state-cell.ts';
import { fakeCore } from './fake-core.ts';
import type { FakeCore } from './fake-core.ts';
import { fakeExec } from './fake-runtime.ts';
import type { JobNode } from './job-rig.ts';

export const JOB_CONFIG: JobConfig = {
  mainClone: '/work/effect',
  home: '/home/octo/.better-effect/agent-director',
  jobTasks: {
    sweep: 'process/tasks/sweep.md',
    watch: 'process/tasks/watch.md',
    polish: 'process/tasks/polish.md',
    heal: 'process/tasks/heal.md',
  },
  workerReport: ['node', 'worker.ts'],
  otelReport: ['node', 'otel.ts'],
};

export interface Sim {
  readonly sends: { readonly slot: string; readonly line: string; readonly file: string }[];
  readonly nudges: { readonly slot: string; readonly nudge: number }[];
  readonly clears: { readonly slot: string; readonly proofText: string }[];
  readonly core: FakeCore;
  passMs: number;
  result: 'completed' | 'failed' | 'missing' | 'bad';
  view: PassView | undefined;
  sendOutcome: SendOutcome | undefined;
  baseFails: boolean;
  clearOutcome: ClearOutcome;
  readonly started: Map<string, number>;
}

export interface SimRig {
  readonly ports: JobPorts;
  readonly memory: JobMemory;
  readonly sim: Sim;
}

export function resultText(runID: string, outcome: 'completed' | 'failed' = 'completed'): string {
  return JSON.stringify({
    version: 1,
    runId: runID,
    outcome,
    summary: 'The pass is done.',
    note: 'none',
  });
}

export function simRig(node: JobNode, over: { readonly passMs?: number } = {}): SimRig {
  const core = fakeCore({
    agents: [
      {
        name: node.slot.slot,
        address: `t-${node.slot.slot}`,
        kind: 'claude',
        status: 'idle',
        turn: 0,
      },
    ],
  });
  const sim: Sim = {
    sends: [],
    nudges: [],
    clears: [],
    core,
    passMs: over.passMs ?? 120_000,
    result: 'completed',
    view: undefined,
    sendOutcome: undefined,
    baseFails: false,
    clearOutcome: 'cleared',
    started: new Map<string, number>(),
  };
  const send: JobPorts['send'] = (input) =>
    op<{ errors: StateError }>('sim-send')(async (ctx): Promise<SendOutcome> => {
      sim.sends.push({ slot: input.slot, line: input.line.line, file: input.file });
      if (sim.sendOutcome !== undefined) return sim.sendOutcome;
      sim.started.set(input.slot, node.world.clock.now());
      await ctx.use(
        patchSlot(node.cell, input.slot, (record) => ({
          ...record,
          phase: 'running',
          session: { ...record.session, state: 'used' },
        })),
      );
      return { kind: 'started', beat: true };
    });
  const observe: JobPorts['observe'] = (slot) =>
    op<{ errors: StateError }>('sim-observe')(async (ctx): Promise<PassView> => {
      if (sim.view !== undefined) return sim.view;
      const run = node.cell.get().slots.find((record) => record.slot === slot)?.run;
      const started = sim.started.get(slot);
      if (run === null || run === undefined || started === undefined) return { kind: 'lost' };
      if (node.world.clock.now() - started < sim.passMs) return { kind: 'working' };
      if (sim.result === 'completed' || sim.result === 'failed') {
        await ctx.use(
          node.files.runs.write(run.runDir, 'result.json', resultText(run.runId, sim.result)),
        );
      }
      if (sim.result === 'bad') {
        await ctx.use(node.files.runs.write(run.runDir, 'result.json', 'not json'));
      }
      return { kind: 'turn-ended' };
    });
  const nudge: JobPorts['nudge'] = (input) =>
    op<{ errors: StateError }>('sim-nudge')(async (): Promise<SendOutcome> => {
      sim.nudges.push({ slot: input.slot, nudge: input.nudge });
      return Promise.resolve({ kind: 'started', beat: true });
    });
  const clear: JobPorts['clear'] = (slot, proofText) =>
    op<{ errors: StateError }>('sim-clear')(async (ctx): Promise<ClearOutcome> => {
      sim.clears.push({ slot, proofText });
      await ctx.use(
        patchSlot(node.cell, slot, (record) => ({
          ...record,
          session: {
            ...record.session,
            state: 'cleared',
            clearedAt: isoOf(node.world.clock.now()),
          },
        })),
      );
      return sim.clearOutcome;
    });
  const ports: JobPorts = {
    ...node.ports,
    exec: fakeExec([
      { match: ['node', 'worker.ts'], output: { stdout: '{}' } },
      { match: ['node', 'otel.ts'], output: { stdout: '{}' } },
    ]),
    files: node.files,
    config: JOB_CONFIG,
    core,
    intervals: { minutes: { sweep: 5, watch: 15, polish: 360, heal: 60 }, missing: [] },
    send,
    nudge,
    observe,
    clear,
    usageOf: () => async () => Promise.resolve(ok({ tokens: 10, cost: 0 })),
    standOnBase: () => {
      const result: Op<string, GitError> = async () =>
        Promise.resolve(
          sim.baseFails
            ? err(new GitError({ message: 'dirty', args: ['status'], stderr: 'dirty' }))
            : ok('sha'),
        );
      return result;
    },
  };
  return { ports, memory: jobMemory(), sim };
}
