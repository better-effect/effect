import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { JobPassPorts, JobStore } from '@better-effect/zf-job-contract';
import { RUN_FILES, ownValue, startedAtOf } from '@better-effect/zf-model';
import type { JobName, StateError } from '@better-effect/zf-model';
import { gateTimes } from './gate-times.ts';
import { minutesOf } from './job-kit.ts';
import type { JobPorts } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';
import { parseJobResult } from './job-order.ts';

export const JOB_MEMORY_FOLDER = 'job-memory';
export const UNREADABLE_EVENT = 'job-store-unreadable';

type StorePorts = Pick<JobPorts, 'files' | 'log' | 'config'>;

export function storeOf(ports: StorePorts, job: JobName): JobStore {
  const dir = `${ports.config.home}/${JOB_MEMORY_FOLDER}`;
  const name = `${job}.json`;
  const { runs } = ports.files;
  return {
    read: () =>
      op<{ errors: StateError }>('job-store-read')(async (ctx): Promise<unknown> => {
        const text = await ctx.use(runs.read(dir, name));
        if (text === undefined) return undefined;
        const parsed = parseJson(text);
        if (parsed.kind === 'ok') return parsed.value;
        ports.log.event({ event: UNREADABLE_EVENT, detail: { job } });
        return undefined;
      }),
    write: (value) =>
      op<{ errors: StateError }>('job-store-write')(async (ctx) => {
        const text: unknown = JSON.stringify(value);
        if (!isString(text))
          return panic(new TypeError(`the store value of ${job} has no JSON text`));
        if ((await ctx.use(runs.read(dir, name))) === text) return;
        await ctx.use(runs.write(dir, name, text));
      }),
  };
}

export function completedIn(
  ports: Pick<JobPorts, 'files'>,
  pass: { readonly runId: string; readonly runDir: string },
): (runId: string) => Op<boolean, StateError> {
  return (runId) =>
    op<{ errors: StateError }>('job-completed-run')(async (ctx) => {
      if (startedAtOf(runId) === undefined || runId.split(/[\\/]/u).includes('..')) return false;
      const root = pass.runDir.slice(0, pass.runDir.length - pass.runId.length);
      const text = await ctx.use(ports.files.runs.read(`${root}${runId}`, RUN_FILES.result));
      const parsed = parseJobResult(text ?? '', runId);
      return parsed.kind === 'ok' && parsed.value.outcome === 'completed';
    });
}

export function passPortsOf(
  ports: JobPorts,
  input: {
    readonly self: Pick<LeaseSelf, 'slot' | 'job' | 'agentId'>;
    readonly completed: JobPassPorts['completed'];
    readonly comparison?: JobPassPorts['comparison'];
    readonly initialOrders?: JobPassPorts['initialOrders'];
  },
): JobPassPorts {
  const { job, slot, agentId } = input.self;
  const { login, machine } = ports.state.get();
  const { jobRights = {}, jobOptions = {} } = ports.facts.config;
  return {
    gateTimes: (since) => gateTimes(ports, since),
    tracker: ports.tracker,
    board: ports.board,
    git: ports.git,
    clock: ports.clock,
    log: ports.log,
    state: ports.state.get,
    store: storeOf(ports, job),
    completed: input.completed,
    initialOrders: input.initialOrders,
    comparison: input.comparison,
    signals: ports.signals,
    setup: {
      ...ports.facts,
      job,
      slot,
      agentId,
      mainClone: ports.config.mainClone,
      login,
      machine,
      everyMinutes: minutesOf(ports.intervals, job),
      may: (right) => ownValue(jobRights, job)?.includes(right) === true,
      options: ownValue(jobOptions, job),
    },
  };
}
