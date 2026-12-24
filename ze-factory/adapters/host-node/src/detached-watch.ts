import { settleSync } from '@better-effect/kernel';
import { EXEC_OUTPUT_LIMIT, STOP_POLL_MS } from './exec-run.ts';
import { exitOf, jobFilesOf, jobText, spaced } from './detached-job.ts';
import type { DetachedJob, JobExit } from './detached-job.ts';
import { parseProcesses, treeOf, treeSnapshot, verifiedTargets } from './process-tree.ts';

export const FLAG_CHECK_MS = 500;
export const FILE_CHECK_MS = 5000;

export interface JobBell {
  readonly ring: () => void;
  readonly rung: () => boolean;
  readonly pause: (ms: number) => Promise<void>;
  readonly close: () => void;
}

export interface JobHost {
  readonly ownPid: number;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly read: (file: string) => string | undefined;
  readonly write: (file: string, text: string) => void;
  readonly remove: (file: string) => void;
  readonly sizeOf: (file: string) => number;
  readonly isAlive: (pid: number) => boolean;
  readonly startOf: (pid: number) => string | undefined;
  readonly processesOf: () => string | undefined;
  readonly signalGroup: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
  readonly signalPid: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
  readonly bell: (folder: string) => JobBell;
}

export type JobEnd =
  | { readonly kind: 'exit'; readonly exit: JobExit }
  | { readonly kind: 'lost' | 'timeout' | 'hung' | 'too-large' | 'stopped' | 'left' };

export interface LiveJob {
  readonly job: DetachedJob;
  readonly folder: string;
  readonly bell: JobBell;
  readonly own: { exited: boolean } | undefined;
  stopped: boolean;
  flag: { readonly aborted: boolean } | undefined;
  hangMs: number | undefined;
}

export interface WatchRules {
  readonly grace: number;
  readonly keeps: () => boolean;
}

export function sameJobProcess(host: JobHost, job: DetachedJob): boolean {
  if (!host.isAlive(job.pid)) return false;
  const start = host.startOf(job.pid);
  return start !== undefined && spaced(start) === job.start;
}

export function mayLive(host: JobHost, job: DetachedJob): boolean {
  if (!host.isAlive(job.pid)) return false;
  const start = host.startOf(job.pid);
  return start === undefined || spaced(start) === job.start;
}

export function readExit(host: JobHost, folder: string, id: string): JobExit | undefined {
  return exitOf(host.read(jobFilesOf(folder, id).exit));
}

export function removeJob(host: JobHost, folder: string, id: string): void {
  const files = jobFilesOf(folder, id);
  for (const file of [files.job, files.exit, files.log, files.errors]) {
    settleSync(() => {
      host.remove(file);
    });
  }
}

export async function endJobTree(
  host: JobHost,
  place: { readonly folder: string; readonly job: DetachedJob },
  grace: number,
): Promise<boolean> {
  const { folder, job } = place;
  const listed = parseProcesses(host.processesOf());
  const leads = (all: typeof listed): boolean =>
    all.some(
      (entry) => entry.pid === job.pid && entry.pgid === job.pid && entry.started === job.start,
    );
  if (job.pid === host.ownPid || !leads(listed)) return false;
  settleSync(() => {
    host.write(jobFilesOf(folder, job.id).job, jobText({ ...job, stopping: true }));
  });
  const snapshot = treeOf(listed, job.pid);
  const signalAll = (fresh: typeof listed, signal: NodeJS.Signals): void => {
    if (leads(fresh)) host.signalGroup(job.pid, signal);
    for (const target of verifiedTargets({ snapshot, fresh, ownPid: host.ownPid })) {
      if (target.pgid !== job.pid || !leads(fresh)) host.signalPid(target.pid, signal);
    }
  };
  signalAll(listed, 'SIGTERM');
  for (let waited = 0; waited < grace; waited += STOP_POLL_MS) {
    if (snapshot.every((entry) => host.signalPid(entry.pid, 0) === 'gone')) return true;
    await host.sleep(STOP_POLL_MS);
  }
  signalAll(parseProcesses(host.processesOf()), 'SIGKILL');
  return true;
}

async function endOwnGroup(host: JobHost, live: LiveJob, grace: number): Promise<void> {
  const { own, job } = live;
  if (own === undefined || own.exited) return;
  host.signalGroup(job.pid, 'SIGTERM');
  for (let waited = 0; waited < grace && !hasExited(own); waited += STOP_POLL_MS) {
    await host.sleep(STOP_POLL_MS);
  }
  if (!hasExited(own)) host.signalGroup(job.pid, 'SIGKILL');
}

function hasExited(own: { readonly exited: boolean }): boolean {
  return own.exited;
}

function goneNow(host: JobHost, live: LiveJob): boolean {
  if (live.own !== undefined) return live.own.exited;
  return !mayLive(host, live.job);
}

function endOnFiles(host: JobHost, live: LiveJob): JobEnd | 'too-large' | undefined {
  const { folder, job } = live;
  const exit = readExit(host, folder, job.id);
  if (exit !== undefined) return { kind: 'exit', exit };
  if (goneNow(host, live)) {
    const late = readExit(host, folder, job.id);
    return late === undefined ? { kind: 'lost' } : { kind: 'exit', exit: late };
  }
  const files = jobFilesOf(folder, job.id);
  const bytes = host.sizeOf(files.log) + host.sizeOf(files.errors);
  return bytes > EXEC_OUTPUT_LIMIT ? 'too-large' : undefined;
}

interface HangLook {
  at: number | undefined;
  seen: string | undefined;
}

function hangs(host: JobHost, live: LiveJob, look: HangLook): boolean {
  const { hangMs, job } = live;
  if (hangMs === undefined) return false;
  if (look.at !== undefined && host.now() - look.at < hangMs) return false;
  const now = treeSnapshot(host.processesOf(), job.pid);
  const same = look.at !== undefined && now !== undefined && now === look.seen;
  look.at = host.now();
  look.seen = now;
  return same;
}

type Cut = 'timeout' | 'hung' | 'too-large' | 'stopped';

async function cutJob(
  host: JobHost,
  live: LiveJob,
  cut: { readonly kind: Cut; readonly grace: number },
): Promise<JobEnd> {
  const over = await endJobTree(host, live, cut.grace);
  if (!over) await endOwnGroup(host, live, cut.grace);
  return { kind: cut.kind };
}

function stopAsked(live: LiveJob): boolean {
  return live.stopped || live.flag?.aborted === true;
}

function lookOnce(
  host: JobHost,
  live: LiveJob,
  look: { readonly hang: HangLook; nextRead: number },
): JobEnd | Cut | undefined {
  const { job } = live;
  const now = host.now();
  const late = now - job.startedAt >= job.limitMs;
  if (late || live.bell.rung() || now >= look.nextRead) {
    look.nextRead = now + FILE_CHECK_MS;
    const found = endOnFiles(host, live);
    if (found !== undefined) return found;
  }
  if (late) return 'timeout';
  return hangs(host, live, look.hang) ? 'hung' : undefined;
}

export async function watchJob(host: JobHost, live: LiveJob, rules: WatchRules): Promise<JobEnd> {
  const { job, bell } = live;
  const { grace } = rules;
  const look = { hang: { at: undefined, seen: undefined }, nextRead: 0 };
  try {
    for (;;) {
      if (stopAsked(live)) {
        return rules.keeps()
          ? { kind: 'left' }
          : await cutJob(host, live, { kind: 'stopped', grace });
      }
      const found = lookOnce(host, live, look);
      if (typeof found === 'string') return await cutJob(host, live, { kind: found, grace });
      if (found !== undefined) return found;
      const left = job.startedAt + job.limitMs - host.now();
      await bell.pause(Math.max(1, Math.min(FLAG_CHECK_MS, left)));
    }
  } finally {
    bell.close();
  }
}
