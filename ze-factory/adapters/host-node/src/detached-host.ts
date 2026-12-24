import path from 'node:path';
import { DEFAULT_CLOCK, settleSync } from '@better-effect/kernel';
import { RUN_FILES } from '@better-effect/zf-model';
import { DETACHED_IO } from './airlocks/detached-io.ts';
import type { JobStart } from './airlocks/detached-io.ts';
import { HOST } from './airlocks/exec-call.ts';
import { RUN_LIST_DEPTH } from './airlocks/run-list.ts';
import { EXIT_SUFFIX, JOB_SUFFIX, jobWrapper } from './detached-job.ts';
import type { JobBell, JobHost } from './detached-watch.ts';
import { startOfPid } from './process-start.ts';
import { parseProcesses } from './process-tree.ts';

export interface JobChild {
  readonly pid?: number | undefined;
  readonly once: (event: 'error' | 'exit', heard: (value: unknown) => void) => unknown;
  readonly unref: () => void;
  readonly kill: (signal: NodeJS.Signals) => boolean;
}

export interface DetachedHost extends JobHost {
  readonly makeFolder: (folder: string) => void;
  readonly spawn: (input: JobStart) => JobChild;
  readonly append: (from: string, to: string) => void;
  readonly jobFiles: (root: string) => readonly string[];
  readonly groups: { readonly add: (pid: number) => void; readonly remove: (pid: number) => void };
}

export function jobBell(folder: string): JobBell {
  let rung = false;
  let wake: (() => void) | undefined;
  const ring = (): void => {
    rung = true;
    wake?.();
  };
  const watched = settleSync(() =>
    DETACHED_IO.watch(folder, (name) => {
      if (name === null || name.endsWith(EXIT_SUFFIX)) ring();
    }),
  );
  return {
    ring,
    rung: () => {
      const was = rung;
      rung = false;
      return was;
    },
    pause: async (ms) => {
      if (rung) return;
      const woken = new Promise<void>((resolve) => {
        wake = resolve;
      });
      await Promise.race([woken, DEFAULT_CLOCK.sleep(ms)]);
      wake = undefined;
    },
    close: () => {
      if (watched.kind === 'ok') watched.value.close();
    },
  };
}

function jobFilesUnder(root: string): readonly string[] {
  const found: string[] = [];
  const walk = (folder: string, depth: number): void => {
    const read = settleSync(() => DETACHED_IO.entries(folder));
    if (read.kind !== 'ok') return;
    if (read.value.some((entry) => entry.name === RUN_FILES.runId && entry.isFile())) {
      const jobs = path.join(folder, RUN_FILES.heavyJobs);
      const names = settleSync(() => DETACHED_IO.entries(jobs));
      if (names.kind !== 'ok') return;
      for (const { name } of names.value) {
        if (name.endsWith(JOB_SUFFIX)) found.push(path.join(jobs, name));
      }
      return;
    }
    if (depth >= RUN_LIST_DEPTH) return;
    for (const entry of read.value) {
      if (entry.isDirectory()) walk(path.join(folder, entry.name), depth + 1);
    }
  };
  walk(root, 1);
  return found;
}

function startNow(pid: number): string | undefined {
  return (
    startOfPid(pid) ??
    parseProcesses(HOST.processesOf()).find((entry) => entry.pid === pid)?.started
  );
}

export const DETACHED_HOST: DetachedHost = Object.freeze({
  ownPid: HOST.ownPid,
  groups: HOST.groups,
  processesOf: HOST.processesOf,
  signalGroup: HOST.signalGroup,
  signalPid: HOST.signalPid,
  startOf: startNow,
  now: () => DEFAULT_CLOCK.now(),
  sleep: async (ms: number) => DEFAULT_CLOCK.sleep(ms),
  isAlive: (pid: number) => settleSync(() => DETACHED_IO.probe(pid)).kind === 'ok',
  bell: jobBell,
  read: (file: string) => {
    const read = settleSync(() => DETACHED_IO.read(file));
    return read.kind === 'ok' ? read.value : undefined;
  },
  sizeOf: (file: string) => {
    const seen = settleSync(() => DETACHED_IO.size(file));
    return seen.kind === 'ok' ? seen.value : 0;
  },
  write: DETACHED_IO.write,
  remove: DETACHED_IO.remove,
  append: DETACHED_IO.append,
  makeFolder: DETACHED_IO.makeFolder,
  jobFiles: jobFilesUnder,
  spawn: (input: JobStart) => DETACHED_IO.spawn(input, jobWrapper()),
});
