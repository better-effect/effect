import path from 'node:path';
import { err, ok, op, settle, settleSync } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { ExecError, KILL_GRACE_MS, jobFolderOf, jobsRootOf } from '@better-effect/zf-model';
import type { DeniedVariables, Environment, GitError } from '@better-effect/zf-model';
import type {
  AdoptInput,
  AdoptReport,
  Exec,
  ExecInput,
  ExecOutput,
  HeavyJobOwner,
  HeavyJobs,
} from '@better-effect/zf-ports';
import { JOB_SUFFIX, digestOf, jobFilesOf, jobOf, jobText, spaced } from './detached-job.ts';
import type { DetachedJob } from './detached-job.ts';
import {
  FLAG_CHECK_MS,
  endJobTree,
  mayLive,
  readExit,
  removeJob,
  sameJobProcess,
  watchJob,
} from './detached-watch.ts';
import type { JobEnd, LiveJob } from './detached-watch.ts';
import { DETACHED_HOST } from './detached-host.ts';
import type { DetachedHost, JobChild } from './detached-host.ts';
import { environmentOf, tracedEnvironment } from './exec-environment.ts';
import type { TraceParent } from './exec-environment.ts';
import { failureOf, timeoutFailure } from './exec-failures.ts';
import { PIPE_GRACE_MS, STOP_POLL_MS } from './exec-run.ts';

export interface DetachedJobsInput {
  readonly base: Environment;
  readonly denied?: DeniedVariables;
  readonly plain: Exec;
  readonly headOf: (cwd: string) => Op<string, GitError>;
  readonly home: string;
  readonly killGrace?: number;
  readonly host?: DetachedHost;
  readonly traceParent?: TraceParent;
}

interface Entry {
  readonly live: LiveJob;
  readonly done: Promise<JobEnd>;
  readonly state: { ended: boolean };
}

type Started =
  | { readonly kind: 'started'; readonly entry: Entry }
  | { readonly kind: 'plain' }
  | { readonly kind: 'fault'; readonly error: ExecError };

function fault(input: ExecInput, why: string, reason: ExecError['reason']): ExecError {
  return new ExecError({
    message: `${input.command}: ${why}`,
    command: [input.command, ...input.args],
    reason,
  });
}

type Unfinished = Exclude<JobEnd, { readonly kind: 'exit' }>;

function endFault(input: ExecInput, end: Unfinished, limitMs: number): ExecError {
  const { kind } = end;
  switch (kind) {
    case 'timeout':
      return timeoutFailure({ ...input, timeout: limitMs });
    case 'hung':
      return fault(
        input,
        `hung: no process of its tree changed in ${String(input.hang?.checkMs)} ms`,
        'timeout',
      );
    case 'too-large':
      return fault(input, 'output is larger than the limit', 'failed');
    case 'lost':
      return fault(input, 'its detached job ended with no exit file', 'failed');
    case 'left':
      return fault(input, 'left to the next runner', 'failed');
    case 'stopped':
      return fault(input, 'stopped, the run no longer owns its worktree', 'failed');
    default:
      return kind satisfies never;
  }
}

function mayDetach(input: ExecInput): boolean {
  return input.stdin === undefined && input.cwd !== undefined;
}

function dropJob(host: DetachedHost, live: LiveJob, end: JobEnd): void {
  if (end.kind === 'left') return;
  if (end.kind === 'exit' || live.own !== undefined || !mayLive(host, live.job)) {
    removeJob(host, live.folder, live.job.id);
  }
}

function supervised(input: ExecInput): boolean {
  return input.gate !== undefined || input.heavy === true;
}

function outputOf(
  host: DetachedHost,
  live: LiveJob,
  input: ExecInput,
  end: JobEnd,
): OpResult<ExecOutput, ExecError> {
  const { folder, job } = live;
  const files = jobFilesOf(folder, job.id);
  const { logFile } = input;
  if (end.kind === 'left') return err(endFault(input, end, job.limitMs));
  if (logFile !== undefined) {
    const copied = settleSync(() => {
      host.append(files.log, logFile);
    });
    if (copied.kind !== 'ok') {
      const why = `its log cannot be written: ${errorMessage(copied.defect)}`;
      return err(fault(input, why, 'failed'));
    }
  }
  if (end.kind !== 'exit') return err(endFault(input, end, job.limitMs));
  if (end.exit.missing) return err(fault(input, 'the program is not found', 'not-installed'));
  const { code } = end.exit;
  if (logFile !== undefined) return ok({ code, stdout: '', stderr: '' });
  return ok({ code, stdout: host.read(files.log) ?? '', stderr: host.read(files.errors) ?? '' });
}

async function exiting(child: JobChild): Promise<unknown> {
  return new Promise((resolve) => {
    child.once('error', resolve);
    child.once('exit', () => {
      resolve(undefined);
    });
  });
}

async function endLeftovers(host: DetachedHost, pid: number, grace: number): Promise<void> {
  const gone = (): boolean => host.signalGroup(pid, 0) === 'gone';
  for (let waited = 0; waited < PIPE_GRACE_MS && !gone(); waited += STOP_POLL_MS) {
    await host.sleep(STOP_POLL_MS);
  }
  if (gone()) return;
  host.signalGroup(pid, 'SIGTERM');
  for (let waited = 0; waited < grace && !gone(); waited += STOP_POLL_MS) {
    await host.sleep(STOP_POLL_MS);
  }
  if (!gone()) host.signalGroup(pid, 'SIGKILL');
}

async function follow(entry: Entry, input: ExecInput, signal: AbortSignal): Promise<JobEnd> {
  const { live } = entry;
  live.flag = input.abort;
  live.hangMs = input.hang?.checkMs;
  const onAbort = (): void => {
    live.stopped = true;
    live.bell.ring();
  };
  if (signal.aborted) onAbort();
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await entry.done;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function ended(entry: Entry): Promise<JobEnd> {
  entry.live.stopped = true;
  entry.live.bell.ring();
  return entry.done;
}

function isWanted(job: DetachedJob, folder: string, runs: AdoptInput['runs']): boolean {
  return (
    jobFolderOf(job.home, job.runId) === folder &&
    runs.some((run) => run.runId === job.runId && run.runDir === job.runDir)
  );
}

export function detachedJobs(given: DetachedJobsInput): HeavyJobs {
  const { plain, home } = given;
  const host = given.host ?? DETACHED_HOST;
  const grace = given.killGrace ?? KILL_GRACE_MS;
  const adopted = new Set<Entry>();
  const owned = new Set<JobChild>();
  const switches = { keep: false };
  let made = 0;
  let epoch: string | undefined;
  const rules = { grace, keeps: () => switches.keep };

  const epochNow = (): string => {
    epoch ??= `${String(host.ownPid)} ${spaced(host.startOf(host.ownPid) ?? 'unknown')}`;
    return epoch;
  };

  const track = (live: LiveJob): Entry => {
    const state = { ended: false };
    const watching = async (): Promise<JobEnd> => {
      try {
        return await watchJob(host, live, rules);
      } finally {
        state.ended = true;
      }
    };
    return { live, state, done: watching() };
  };

  const taken = (
    entry: Entry,
    input: ExecInput,
    signal: AbortSignal,
  ): Op<ExecOutput | undefined, ExecError> =>
    op<{ errors: ExecError }>('detached-taken')(async (ctx) => {
      const end = await follow(entry, input, signal);
      const { live } = entry;
      const lost = end.kind === 'lost' && live.own === undefined;
      const output = lost ? undefined : outputOf(host, live, input, end);
      dropJob(host, live, end);
      signal.throwIfAborted();
      if (output === undefined) return undefined;
      return output.kind === 'ok' ? output.value : ctx.fail(output.error);
    });

  const headOf = (cwd: string): Op<string | undefined> =>
    op('detached-head')(async (ctx) => {
      const read = await ctx.use(settle(given.headOf(cwd)));
      const head = read.kind === 'ok' ? read.value.trim() : '';
      return head === '' ? undefined : head;
    });

  const begin = async (
    owner: HeavyJobOwner,
    input: ExecInput,
    place: { readonly cwd: string; readonly head: string },
  ): Promise<Started> => {
    const folder = jobFolderOf(home, owner.runId);
    made += 1;
    const startedAt = host.now();
    const id = `${owner.kind}-${String(startedAt)}-${String(host.ownPid)}-${String(made)}`;
    const files = jobFilesOf(folder, id);
    const command = [input.command, ...input.args];
    const spawned = settleSync(() => {
      host.makeFolder(folder);
      return host.spawn({
        files,
        command,
        cwd: place.cwd,
        env: tracedEnvironment(
          environmentOf(given.base, input.env, given.denied),
          { heavy: true },
          given.traceParent,
        ),
        merged: input.logFile !== undefined,
      });
    });
    if (spawned.kind !== 'ok') return { kind: 'plain' };
    const child = spawned.value;
    const exit = exiting(child);
    const { pid } = child;
    if (pid === undefined) {
      removeJob(host, folder, id);
      return { kind: 'fault', error: failureOf(input, await exit) };
    }
    const start = host.startOf(pid);
    const job: DetachedJob = {
      id,
      kind: owner.kind,
      slot: owner.slot,
      runId: owner.runId,
      runDir: owner.runDir,
      command,
      cwd: place.cwd,
      head: place.head,
      digest: digestOf(input),
      pid,
      start: spaced(start ?? ''),
      startedAt,
      limitMs: input.timeout,
      home,
      epoch: epochNow(),
      ...(input.gate === undefined ? {} : { gate: input.gate }),
    };
    const written = settleSync(() => {
      if (start !== undefined) host.write(files.job, jobText(job));
      return start !== undefined;
    });
    if (written.kind !== 'ok' || !written.value) {
      child.kill('SIGKILL');
      await exit;
      removeJob(host, folder, id);
      return { kind: 'plain' };
    }
    const own = { exited: false };
    const live: LiveJob = {
      job,
      folder,
      own,
      bell: host.bell(folder),
      stopped: false,
      flag: input.abort,
      hangMs: input.hang?.checkMs,
    };
    host.groups.add(pid);
    owned.add(child);
    child.once('exit', () => {
      own.exited = true;
      owned.delete(child);
      live.bell.ring();
    });
    return { kind: 'started', entry: track(live) };
  };

  const execFor =
    (owner: HeavyJobOwner): Exec =>
    (input) =>
      op<{ errors: ExecError }>('detached-exec')(async (ctx) => {
        const { cwd } = input;
        const head = cwd !== undefined && mayDetach(input) ? await ctx.use(headOf(cwd)) : undefined;
        if (cwd === undefined || head === undefined) return ctx.use(plain(input));
        const started = await begin(owner, input, { cwd, head });
        if (started.kind === 'fault') return ctx.fail(started.error);
        if (started.kind === 'plain') return ctx.use(plain(input));
        const { entry } = started;
        const { pid } = entry.live.job;
        try {
          const output = await ctx.use(taken(entry, input, ctx.signal));
          if (supervised(input)) await endLeftovers(host, pid, grace);
          return output ?? ctx.fail(fault(input, 'its detached job is lost', 'failed'));
        } finally {
          host.groups.remove(pid);
        }
      });

  const waitOther = async (entry: Entry, input: ExecInput, signal: AbortSignal): Promise<void> => {
    const over = { done: entry.state.ended };
    const watching = async (): Promise<void> => {
      await entry.done;
      over.done = true;
    };
    const ending = watching();
    while (!over.done && !signal.aborted && input.abort?.aborted !== true) {
      await Promise.race([ending, host.sleep(FLAG_CHECK_MS)]);
    }
  };

  const collect: HeavyJobs['collect'] = (owner, input) =>
    op<{ errors: ExecError }>('detached-collect')(async (ctx) => {
      const mine = [...adopted].filter((entry) => entry.live.job.runId === owner.runId);
      const here = mine.filter((entry) => entry.live.job.cwd === input.cwd);
      if (here.length === 0 || input.cwd === undefined) return undefined;
      const head = await ctx.use(headOf(input.cwd));
      const digest = digestOf(input);
      for (const entry of here) {
        const { job } = entry.live;
        if (job.head !== head) {
          adopted.delete(entry);
          dropJob(host, entry.live, await ended(entry));
        } else if (job.digest === digest && job.kind === owner.kind) {
          adopted.delete(entry);
          running.add(entry);
          try {
            return await ctx.use(taken(entry, input, ctx.signal));
          } finally {
            running.delete(entry);
          }
        }
      }
      for (const entry of here) {
        if (adopted.has(entry)) await waitOther(entry, input, ctx.signal);
      }
      ctx.signal.throwIfAborted();
      return undefined;
    });

  const running = new Set<Entry>();

  const otherOwner = (job: DetachedJob): boolean => {
    if (job.home !== home || job.epoch === epochNow()) return true;
    const writer = Number(job.epoch.split(' ')[0]);
    const start = host.isAlive(writer) ? host.startOf(writer) : undefined;
    return start !== undefined && `${String(writer)} ${spaced(start)}` === job.epoch;
  };

  const swept = async (folder: string, job: DetachedJob): Promise<keyof AdoptReport> => {
    const over = sameJobProcess(host, job) && (await endJobTree(host, { folder, job }, grace));
    if (over || !mayLive(host, job)) removeJob(host, folder, job.id);
    return over ? 'ended' : 'stale';
  };

  const adoptOne = async (
    file: string,
    runs: AdoptInput['runs'],
  ): Promise<keyof AdoptReport | undefined> => {
    const folder = path.dirname(file);
    const id = path.basename(file, JOB_SUFFIX);
    const job = jobOf(host.read(file), id);
    if (job === undefined) return 'stale';
    if (otherOwner(job)) return undefined;
    if (job.stopping === true || !isWanted(job, folder, runs)) return swept(folder, job);
    const finished = readExit(host, folder, id) !== undefined;
    if (!finished && !sameJobProcess(host, job)) {
      if (!mayLive(host, job)) removeJob(host, folder, id);
      return 'stale';
    }
    adopted.add(
      track({
        job,
        folder,
        own: undefined,
        bell: host.bell(folder),
        stopped: false,
        flag: undefined,
        hangMs: undefined,
      }),
    );
    return finished ? 'finished' : 'adopted';
  };

  return {
    execFor,
    collect,
    adoptJobs: (input) =>
      op('detached-adopt')(async () => {
        const done = await Promise.all(
          host.jobFiles(jobsRootOf(home)).map(async (file) => adoptOne(file, input.runs)),
        );
        const count = (kind: keyof AdoptReport): number =>
          done.filter((each) => each === kind).length;
        return {
          finished: count('finished'),
          adopted: count('adopted'),
          stale: count('stale'),
          ended: count('ended'),
        };
      }),
    running: () =>
      [...adopted, ...running]
        .filter((entry) => !entry.state.ended)
        .map(({ live: { job } }) => ({
          slot: job.slot,
          ...(job.gate === undefined ? {} : { gate: job.gate }),
        })),
    keepChildren: () => {
      switches.keep = true;
      for (const child of owned) child.unref();
      for (const child of owned) if (child.pid !== undefined) host.groups.remove(child.pid);
    },
    close: () =>
      op('detached-close')(async () => {
        await Promise.all(
          [...adopted].map(async (entry) => {
            const finished = entry.state.ended;
            const end = await ended(entry);
            if (!finished) dropJob(host, entry.live, end);
          }),
        );
      }),
  };
}
