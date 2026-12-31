import { EventEmitter } from 'node:events';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { JobStart } from '../../src/airlocks/detached-io.ts';
import type { DetachedHost } from '../../src/detached-host.ts';
import { jobFolderOf } from '@better-effect/zf-model';
import { JOB_SUFFIX, jobText } from '../../src/detached-job.ts';
import type { DetachedJob } from '../../src/detached-job.ts';

export const START = 'Thu Dec 24 09:00:00 2026';
export const OTHER_START = 'Thu Dec 24 09:30:00 2026';
export const HOME = '/home/me/.runner';
export const RUN_DIR = '/runs/r1';
export const JOBS = `${HOME}/jobs/r1`;
export const NOW = 1_000_000;
const OWN_PID = 900;

interface FakeProcess {
  readonly start: string;
  readonly ppid: number;
  readonly pgid: number;
  readonly stubborn: boolean;
  time: string;
}

interface Sleeper {
  readonly at: number;
  readonly wake: () => void;
}

export interface FakeJobsHost {
  readonly host: DetachedHost;
  readonly files: Map<string, string>;
  readonly signals: string[];
  readonly spawned: JobStart[];
  readonly process: (pid: number, over?: Partial<FakeProcess>) => void;
  readonly die: (pid: number) => void;
  readonly put: (job: DetachedJob) => void;
  readonly exit: (id: string, text: string) => void;
  readonly advance: (ms: number) => Promise<void>;
  readonly flags: { startReads: boolean; writes: boolean; spawns: boolean };
}

export function sampleJob(over: Partial<DetachedJob> = {}): DetachedJob {
  return {
    id: 'gate-1-800-1',
    kind: 'gate',
    slot: 'w-1',
    runId: 'r1',
    runDir: RUN_DIR,
    command: ['pnpm', 'preflight'],
    cwd: '/tree',
    head: 'abc',
    digest: 'd1',
    pid: 5000,
    start: START,
    startedAt: NOW,
    limitMs: 60_000,
    home: HOME,
    epoch: `800 ${START}`,
    ...over,
  };
}

export function exitText(code: number): string {
  return `${JSON.stringify({ code, signal: null, endedAt: 1, missing: false })}\n`;
}

async function settled(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await DEFAULT_CLOCK.sleep(0);
  }
}

export function fakeJobsHost(): FakeJobsHost {
  const files = new Map<string, string>();
  const processes = new Map<number, FakeProcess>();
  const children = new Map<number, EventEmitter>();
  const signals: string[] = [];
  const spawned: JobStart[] = [];
  const flags = { startReads: true, writes: true, spawns: true };
  const sleepers = new Set<Sleeper>();
  let now = NOW;
  let nextPid = 7000;
  const add = (pid: number, over: Partial<FakeProcess> = {}): void => {
    processes.set(pid, {
      start: START,
      ppid: 1,
      pgid: pid,
      stubborn: false,
      time: '0:01',
      ...over,
    });
  };
  add(OWN_PID);
  const die = (pid: number): void => {
    processes.delete(pid);
    children.get(pid)?.emit('exit', 0);
  };
  const hit = (pid: number, signal: NodeJS.Signals | 0): void => {
    if (signal === 0) return;
    if (signal === 'SIGKILL' || processes.get(pid)?.stubborn === false) die(pid);
  };
  const sleepUntil = async (ms: number, armed: (sleeper: Sleeper) => void): Promise<void> =>
    new Promise((resolve) => {
      const sleeper: Sleeper = {
        at: now + ms,
        wake: () => {
          sleepers.delete(sleeper);
          resolve();
        },
      };
      sleepers.add(sleeper);
      armed(sleeper);
    });
  const host: DetachedHost = {
    ownPid: OWN_PID,
    groups: { add: () => undefined, remove: () => undefined },
    now: () => now,
    sleep: async (ms) => sleepUntil(ms, () => undefined),
    read: (file) => files.get(file),
    write: (file, text) => {
      if (!flags.writes) unreachable('the disk is full');
      files.set(file, text);
    },
    remove: (file) => {
      files.delete(file);
    },
    sizeOf: (file) => files.get(file)?.length ?? 0,
    isAlive: (pid) => processes.has(pid),
    startOf: (pid) => (flags.startReads ? processes.get(pid)?.start : undefined),
    processesOf: () =>
      [...processes]
        .map(([pid, seen]) =>
          [pid, seen.ppid, seen.pgid, seen.start, seen.time].map(String).join(' '),
        )
        .join('\n'),
    signalGroup: (pgid, signal) => {
      const members = [...processes].filter(([, seen]) => seen.pgid === pgid);
      if (members.length === 0) return 'gone';
      if (signal !== 0) signals.push(`group ${String(pgid)} ${signal}`);
      for (const [pid] of members) hit(pid, signal);
      return 'sent';
    },
    signalPid: (pid, signal) => {
      if (!processes.has(pid)) return 'gone';
      if (signal !== 0) signals.push(`pid ${String(pid)} ${signal}`);
      hit(pid, signal);
      return 'sent';
    },
    bell: () => {
      let rung = false;
      let current: Sleeper | undefined;
      return {
        ring: () => {
          rung = true;
          current?.wake();
        },
        rung: () => {
          const was = rung;
          rung = false;
          return was;
        },
        pause: async (ms) => {
          if (rung) return;
          await sleepUntil(ms, (sleeper) => {
            current = sleeper;
          });
        },
        close: () => undefined,
      };
    },
    makeFolder: () => undefined,
    append: (from, to) => {
      files.set(to, `${files.get(to) ?? ''}${files.get(from) ?? ''}`);
    },
    jobFiles: (root) =>
      [...files.keys()].filter((file) => file.startsWith(`${root}/`) && file.endsWith(JOB_SUFFIX)),
    spawn: (input) => {
      if (!flags.spawns) unreachable('no process');
      spawned.push(input);
      nextPid += 1;
      const pid = nextPid;
      add(pid);
      const child = Object.assign(new EventEmitter(), {
        pid,
        unref: () => undefined,
        kill: () => {
          die(pid);
          return true;
        },
      });
      children.set(pid, child);
      return child;
    },
  };
  return {
    host,
    files,
    signals,
    spawned,
    flags,
    process: add,
    die,
    put: (job) => {
      files.set(path.join(jobFolderOf(HOME, job.runId), `${job.id}${JOB_SUFFIX}`), jobText(job));
    },
    exit: (id, text) => {
      files.set(`${JOBS}/${id}.exit.json`, text);
    },
    advance: async (ms) => {
      await settled();
      now += ms;
      for (const sleeper of sleepers) if (sleeper.at <= now) sleeper.wake();
      await settled();
    },
  };
}
