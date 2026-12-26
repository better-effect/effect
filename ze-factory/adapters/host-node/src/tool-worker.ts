import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CLOCK, op, settleSync } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type {
  DeniedVariables,
  Environment,
  ExecError,
  ToolWorkerConfig,
} from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { workerCall } from './airlocks/worker-call.ts';
import { environmentOf } from './exec-environment.ts';
import {
  EXEC_OUTPUT_LIMIT,
  limitFailure,
  stoppedFailure,
  timeoutFailure,
} from './exec-failures.ts';
import { STOP_POLL_MS } from './exec-run.ts';
import type { ExecHost } from './exec-run.ts';

const SECOND_MS = 1000;
const MB = 1_048_576;
const TOOLS: readonly string[] = Object.freeze(['rstest.js', 'nx.js', 'eslint.js']);

export interface ToolWorkerDeps {
  readonly host: Pick<ExecHost, 'groups' | 'signalGroup' | 'spawn'>;
  readonly base: Environment;
  readonly denied?: DeniedVariables;
  readonly clock?: Clock;
}

interface WorkerEnd {
  readonly code: number;
  readonly rss: number;
}

interface Reader {
  text: string;
  end: WorkerEnd | undefined;
}

interface Job {
  readonly mark: string;
  readonly out: Reader;
  readonly err: Reader;
  readonly settled: PromiseWithResolvers<'ended' | 'lost' | 'too-large'>;
}

interface LiveWorker {
  readonly child: ChildProcess;
  readonly key: string;
  job: Job | undefined;
  jobs: number;
  idleSince: number;
  dead: boolean;
}

function readerOf(): Reader {
  return { text: '', end: undefined };
}

function endIn(
  text: string,
  mark: string,
): { readonly text: string; readonly end: WorkerEnd } | undefined {
  const at = text.lastIndexOf(mark);
  if (at < 0 || !text.endsWith('\n')) return undefined;
  const [code = '', rss = ''] = text
    .slice(at + mark.length)
    .trim()
    .split(' ');
  return { text: text.slice(0, at), end: { code: Number(code), rss: Number(rss) } };
}

function toolInput(input: ExecInput): input is ExecInput & { readonly cwd: string } {
  return (
    input.command === 'node' &&
    input.cwd !== undefined &&
    input.logFile === undefined &&
    input.stdin === undefined &&
    input.hang === undefined &&
    input.heavy === true &&
    path.isAbsolute(input.args[0] ?? '') &&
    TOOLS.includes(path.basename(input.args[0] ?? ''))
  );
}

function listen(worker: LiveWorker): void {
  const { child } = worker;
  const heard = (which: 'out' | 'err') => (chunk: string) => {
    const { job } = worker;
    if (job === undefined) return;
    const reader = job[which];
    reader.text += chunk;
    const found = endIn(reader.text, job.mark);
    if (found !== undefined) {
      reader.text = found.text;
      reader.end = found.end;
    }
    if (reader.text.length > EXEC_OUTPUT_LIMIT) job.settled.resolve('too-large');
    if (job.out.end !== undefined && job.err.end !== undefined) job.settled.resolve('ended');
  };
  child.stdout?.setEncoding('utf8').on('data', heard('out'));
  child.stderr?.setEncoding('utf8').on('data', heard('err'));
  child.stdin?.on('error', () => undefined);
  const lost = (): void => {
    worker.dead = true;
    worker.job?.settled.resolve('lost');
  };
  child.once('error', lost);
  child.once('exit', lost);
}

function outputOf(job: Job): ExecOutput {
  return { code: job.out.end?.code ?? 1, stdout: job.out.text, stderr: job.err.text };
}

export interface ToolWorkers {
  readonly exec: (exec: Exec) => Exec;
  readonly count: () => number;
  readonly close: () => void;
}

export function toolWorkers(config: ToolWorkerConfig, deps: ToolWorkerDeps): ToolWorkers {
  const { host, clock = DEFAULT_CLOCK } = deps;
  const live = new Set<LiveWorker>();
  let sweeping: Promise<void> | undefined;

  const end = (worker: LiveWorker): void => {
    live.delete(worker);
    const { pid } = worker.child;
    if (pid === undefined) return;
    host.signalGroup(pid, 'SIGKILL');
    host.groups.remove(pid);
  };

  const sweep = async (): Promise<void> => {
    while (live.size > 0) {
      await clock.sleep(SECOND_MS);
      const late = clock.now() - config.idleSeconds * SECOND_MS;
      for (const worker of live) {
        if (worker.dead || (worker.job === undefined && worker.idleSince <= late)) end(worker);
      }
    }
    sweeping = undefined;
  };

  const started = (key: string, env: NodeJS.ProcessEnv): LiveWorker => {
    const idle = [...live].filter((worker) => worker.job === undefined);
    if (live.size >= config.most && idle[0] !== undefined) end(idle[0]);
    const entry = fileURLToPath(new URL('tool-worker-host.ts', import.meta.url));
    const child = host.spawn({ command: 'node', args: [entry], timeout: 0 }, env);
    const worker: LiveWorker = { child, key, job: undefined, jobs: 0, idleSince: 0, dead: false };
    live.add(worker);
    if (child.pid !== undefined) host.groups.add(child.pid);
    listen(worker);
    sweeping ??= sweep();
    return worker;
  };

  const taken = (key: string, env: NodeJS.ProcessEnv): LiveWorker | undefined => {
    const fits = [...live].find(
      (worker) => worker.key === key && worker.job === undefined && !worker.dead,
    );
    if (fits !== undefined) return fits;
    const busy = [...live].filter((worker) => worker.job !== undefined).length;
    return busy >= config.most ? undefined : started(key, env);
  };

  const kept = (worker: LiveWorker, rss: number): void => {
    worker.job = undefined;
    worker.jobs += 1;
    worker.idleSince = clock.now();
    const spent = worker.jobs >= config.maxJobs || !(rss < config.maxMemoryMb * MB);
    if (spent || worker.dead) end(worker);
  };

  const watched = async (
    input: ExecInput,
    job: Job,
    signal: AbortSignal,
  ): Promise<'ended' | 'lost' | 'too-large' | 'late' | 'stopped'> => {
    const endAt = clock.now() + input.timeout;
    const done = { found: false };
    const watch = async (): Promise<'late' | 'stopped'> => {
      while (!done.found && clock.now() < endAt) {
        if (signal.aborted || input.abort?.aborted === true) return 'stopped';
        await clock.sleep(Math.min(STOP_POLL_MS, Math.max(1, endAt - clock.now())));
      }
      return 'late';
    };
    try {
      return await Promise.race([job.settled.promise, watch()]);
    } finally {
      done.found = true;
    }
  };

  const ranIn = async (
    worker: LiveWorker,
    input: ExecInput & { readonly cwd: string },
    env: NodeJS.ProcessEnv,
    signal: AbortSignal,
  ): Promise<ExecOutput | undefined> => {
    const [entry = '', ...args] = input.args;
    const job: Job = {
      mark: `\u0000zf-${randomUUID()}`,
      out: readerOf(),
      err: readerOf(),
      settled: Promise.withResolvers(),
    };
    worker.job = job;
    worker.child.stdin?.write(
      `${JSON.stringify({ mark: job.mark, entry, args, cwd: input.cwd, env })}\n`,
    );
    const how = await watched(input, job, signal);
    if (how === 'ended') {
      kept(worker, job.out.end?.rss ?? Number.POSITIVE_INFINITY);
      return outputOf(job);
    }
    end(worker);
    if (how === 'lost') return undefined;
    const failures = { late: timeoutFailure, stopped: stoppedFailure, 'too-large': limitFailure };
    return Promise.reject(failures[how](input));
  };

  const run = (
    input: ExecInput & { readonly cwd: string },
  ): Op<ExecOutput | undefined, ExecError> =>
    op<{ errors: ExecError }>('tool-worker-job')(async (ctx) => {
      const env = environmentOf(deps.base, input.env, deps.denied);
      const key = [input.args[0], input.cwd].join('\n');
      const found = settleSync(() => taken(key, env));
      const worker = found.kind === 'ok' ? found.value : undefined;
      if (worker === undefined) return undefined;
      return ctx.use(workerCall(input, async (signal) => ranIn(worker, input, env, signal)));
    });

  return {
    count: () => live.size,
    close: () => {
      for (const worker of live) end(worker);
    },
    exec: (exec) => (input) =>
      toolInput(input)
        ? op<{ errors: ExecError }>('tool-worker')(async (ctx) => {
            const ran = await ctx.use(run(input));
            return ran ?? ctx.use(exec(input));
          })
        : exec(input),
  };
}
