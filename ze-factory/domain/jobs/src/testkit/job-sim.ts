import { err, ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  GitError,
  holdPolicyOf,
  isoOf,
  reportedUsage,
  valueOp,
} from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { jobIntervals, jobMemory } from '../jobs.ts';
import type { JobMemory, JobPorts, PassView } from '../job-kit.ts';
import type { JobConfig } from '../job-order.ts';
import type { SendOutcome, EndOutcome } from '@better-effect/zf-sessions';
import { patchSlot } from '@better-effect/zf-state';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import { fakeExec, sampleConfig, sampleFlags } from '@better-effect/zf-testkit';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { boardKit, kitBoard } from '@better-effect/zf-job-contract/testkit';
import type { BoardKit } from '@better-effect/zf-job-contract/testkit';
import { SAMPLE_JOBS } from './job-plugins.ts';
import type { JobNode } from './job-rig.ts';

export const JOB_CONFIG: JobConfig = Object.freeze({
  mainClone: '/work/effect',
  home: '/home/octo/.better-effect/agent-director',
  jobTasks: Object.freeze({
    sweep: 'process/tasks/sweep.md',
    watch: 'process/tasks/watch.md',
    polish: 'process/tasks/polish.md',
    heal: 'process/tasks/heal.md',
    triage: 'process/tasks/triage.md',
  }),
  workerReport: Object.freeze(['node', 'worker.ts']),
  otelReport: Object.freeze(['node', 'otel.ts']),
  hostRules: Object.freeze([
    'Do not touch another terminal of the session host. Never end or close a session.',
  ]),
});

export interface Sim {
  readonly sends: { readonly slot: string; readonly line: string; readonly file: string }[];
  readonly nudges: {
    readonly slot: string;
    readonly nudge: number;
    readonly problemsFile: string | undefined;
  }[];
  readonly clears: {
    readonly slot: string;
    readonly proofText: string;
    readonly runHeld: boolean;
  }[];
  readonly core: FakeSessionHost;
  readonly board: BoardKit;
  passMs: number;
  result: 'completed' | 'failed' | 'missing' | 'bad';
  view: PassView | undefined;
  sendOutcome: SendOutcome | undefined;
  baseFails: boolean;
  clearOutcome: EndOutcome;
  onNudge: (() => void) | undefined;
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

export function simRig(
  node: JobNode,
  over: {
    readonly passMs?: number;
    readonly config?: JobConfig;
  } = {},
): SimRig {
  const core = fakeSessionHost({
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
    board: boardKit(),
    passMs: over.passMs ?? 120_000,
    result: 'completed',
    view: undefined,
    sendOutcome: undefined,
    baseFails: false,
    clearOutcome: 'ended',
    onNudge: undefined,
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
      sim.nudges.push({
        slot: input.slot,
        nudge: input.nudge,
        problemsFile: input.problemsFile,
      });
      sim.onNudge?.();
      return Promise.resolve({ kind: 'started', beat: true });
    });
  const clear: JobPorts['clear'] = (slot, proofText) =>
    op<{ errors: StateError }>('sim-clear')(async (ctx): Promise<EndOutcome> => {
      const held = node.cell.get().slots.find((record) => record.slot === slot)?.run;
      sim.clears.push({ slot, proofText, runHeld: held !== null && held !== undefined });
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
    tracker: node.tracker,
    exec: fakeExec([
      { match: ['node', 'worker.ts'], output: { stdout: '{}' } },
      { match: ['node', 'otel.ts'], output: { stdout: '{}' } },
    ]),
    files: node.files,
    config: over.config ?? JOB_CONFIG,
    core,
    board: kitBoard(sim.board),
    facts: {
      repository: SAMPLE_REPOSITORY,
      limitsText: '',
      config: sampleConfig(),
      flags: sampleFlags(),
    },
    signals: { stalledAt: () => undefined },
    plugins: SAMPLE_JOBS,
    intervals: { ...jobIntervals('', SAMPLE_JOBS), missing: [] },
    parkPolicy: holdPolicyOf(DEFAULT_TUNING.breakers, 'slot:sim', 'job-passes'),
    failedPasses: 3,
    send,
    nudge,
    observe,
    clear,
    usageOf: () => async () =>
      Promise.resolve(ok(reportedUsage({ tokensIn: 4, tokensCached: 5, tokensOut: 1 }, 0, 'sim'))),
    tracePosted: () => valueOp(undefined),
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
