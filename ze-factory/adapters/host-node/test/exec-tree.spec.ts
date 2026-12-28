import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import { NO_DENIED } from '@better-effect/zf-model';
import { execOf } from '../src/airlocks/exec.ts';
import { HOST, execCall } from '../src/airlocks/exec-call.ts';
import { endLiveExecGroups } from '../src/exec-of.ts';
import { endLiveGroups } from '../src/exec-force.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { parseProcesses, verifiedTargets } from '../src/process-tree.ts';
import {
  endLeftovers,
  failureOf,
  fileHolds,
  isAlive,
  longSleep,
  pidFileIn,
  pidIn,
  runToLimit,
  until,
  valueOf,
} from './exec-kit.ts';

const GRACE = 5000;
const LIMIT = 120_000;
const FORCE_BOUND = 15_000;
const CHECK_MS = 2000;
const IDLE_CHECK_MS = 600;
const READS_OF_TWO_CHECKS = 3;
const SPAWNER =
  "const c=require('node:child_process').spawn(process.execPath,['-e',process.argv[2],process.argv[1]],{detached:true,stdio:'ignore'});" +
  "require('node:fs').writeFileSync(process.argv[1],String(c.pid));setTimeout(()=>{},60000);";
const BUSY = 'const end=Date.now()+60000;while(Date.now()<end){}';
const SLEEP_FOREVER = 'setTimeout(()=>{},60000)';
const holdsPid = (listed: string | undefined, pid: number): boolean =>
  listed !== undefined && new RegExp(String.raw`(^|\s)${String(pid)}(\s|$)`, 'm').test(listed);

describe('exec tree: unit tests generated from this BDD description: Given a command whose work runs in child processes of their own process groups, When the hang check reads the tree and a deadline or an abort ends the command, Then a tree that works is never called hung, and every descendant of the command that is still the same process is ended with it', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-tree-'));
  });

  afterEach(() => {
    endLeftovers(folder);
    rmSync(folder, { recursive: true, force: true });
  });

  const pidFile = (name: string): string => pidFileIn(folder, name);
  const workFile = (): string => path.join(folder, 'works.ready');
  const pidOf = (name: string): number => pidIn(pidFile(name));
  const written = (name: string): boolean => fileHolds(pidFile(name));
  const spawner = (name: string, child: string) => ({
    command: process.execPath,
    args: ['-e', SPAWNER, pidFile(name), child],
    timeout: LIMIT,
  });

  it('[ADX-20] a leader that idles while its child works in a process group of its own is no hang, and a tree that does nothing is one (valid, exceptional)', async () => {
    let inRow = 0;
    const abort = { aborted: false };
    const work = `require('node:fs').writeFileSync(${JSON.stringify(workFile())},'1');${BUSY}`;
    const working = runOp(
      execCall(
        {},
        GRACE,
        { ...spawner('busy', work), hang: { checkMs: CHECK_MS }, abort },
        NO_DENIED,
        {
          ...HOST,
          processesOf: () => {
            if (abort.aborted) return HOST.processesOf();
            const ready = fileHolds(workFile()) && written('busy');
            const listed = ready ? HOST.processesOf() : undefined;
            inRow = ready && holdsPid(listed, pidOf('busy')) ? inRow + 1 : 0;
            return listed;
          },
          cpuTimeOf: (entry) => {
            const time = HOST.cpuTimeOf === undefined ? entry.time : HOST.cpuTimeOf(entry);
            if (time === undefined) inRow = 0;
            return time;
          },
        },
      ),
    );
    const checkedTwice = await until(() => inRow >= READS_OF_TWO_CHECKS);
    abort.aborted = true;
    const stopped = await working;
    expect(checkedTwice).toBe(true);
    expect(failureOf(stopped).message).toBe(
      `${process.execPath}: stopped, the run no longer owns its worktree`,
    );
    const idle = await runOp(
      execCall(
        {},
        GRACE,
        { ...spawner('idle', SLEEP_FOREVER), hang: { checkMs: IDLE_CHECK_MS } },
        NO_DENIED,
        { ...HOST, processesOf: () => (written('idle') ? HOST.processesOf() : undefined) },
      ),
    );
    expect(failureOf(idle).message).toBe(
      `${process.execPath}: hung: no process of its tree changed in ${String(IDLE_CHECK_MS)} ms`,
    );
    expect(await until(() => !isAlive(pidOf('busy')))).toBe(true);
    expect(await until(() => !isAlive(pidOf('idle')))).toBe(true);
  });

  it('[ADX-21] an abort ends a child that left the process group, and nothing of the tree lives after it (exceptional)', async () => {
    const abort = { aborted: false };
    const running = runOp(
      execOf({}, { killGrace: GRACE })({ ...spawner('escaped', SLEEP_FOREVER), abort }),
    );
    expect(await until(() => written('escaped'))).toBe(true);
    abort.aborted = true;
    expect(failureOf(await running).reason).toBe('failed');
    expect(await until(() => !isAlive(pidOf('escaped')))).toBe(true);
  });

  it('[ADX-22] a deadline that falls into the pipe grace after a normal exit sends no signal, ends nobody and gives the real exit (valid)', async () => {
    const helper = pidFile('helper');
    const leader = pidFile('leader');
    const result = await runToLimit(
      execOf(
        {},
        { killGrace: GRACE, pipeGrace: 3000 },
      )({
        command: '/bin/sh',
        args: [
          '-c',
          `echo $$ > ${leader}; ${longSleep(folder).join(' ')} & echo $! > ${helper}; echo hi`,
        ],
        timeout: LIMIT,
      }),
      LIMIT,
      () => fileHolds(helper) && !isAlive(pidIn(leader)),
    );
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hi\n', stderr: '' });
    expect(isAlive(pidOf('helper'))).toBe(true);
  });

  const line = (pid: number, ppid: number, pgid: number, started: string): string =>
    `${String(pid)} ${String(ppid)} ${String(pgid)} ${started} 0:00.01`;
  const START_A = 'Mon Dec 22 10:00:00 2026';
  const START_B = 'Mon Dec 22 10:05:00 2026';

  it('[ADX-23] only a process of the snapshot with the same start time is a target, and never pid 0 or 1, the runner or its group (invalid)', () => {
    const snapshot = parseProcesses(
      [
        line(5000, 4000, 5000, START_A),
        line(5001, 4000, 5001, START_A),
        line(1, 0, 1, START_A),
        line(900, 4000, 900, START_A),
        line(901, 4000, 800, START_A),
        line(5002, 4000, 5002, START_A),
      ].join('\n'),
    );
    const fresh = parseProcesses(
      [
        line(5000, 4000, 5000, START_A),
        line(5001, 4000, 5001, START_B),
        line(1, 0, 1, START_A),
        line(900, 4000, 800, START_A),
        line(800, 1, 800, START_A),
        line(901, 4000, 800, START_A),
      ].join('\n'),
    );
    const targets = verifiedTargets({ snapshot, fresh, ownPid: 800 });
    expect(targets.map((entry) => entry.pid)).toStrictEqual([5000]);
  });

  const hostOf = (
    live: readonly number[],
    list: string,
    calls: (readonly [string, number, string | number])[],
  ): ExecHost => {
    const groups = liveGroups();
    for (const pid of live) groups.add(pid);
    return {
      spawn: () => unreachable('no spawn'),
      append: () => undefined,
      processesOf: () => list,
      signalGroup: (pid, signal) => {
        calls.push(['group', pid, signal]);
        return signal === 0 ? 'gone' : 'sent';
      },
      signalPid: (pid, signal) => {
        calls.push(['pid', pid, signal]);
        return signal === 0 ? 'gone' : 'sent';
      },
      ownPid: 800,
      groups,
      pause: () => undefined,
    };
  };

  it('[ADX-24] the end of the live groups kills each live group and the descendants of each, and no group that has already exited (valid)', () => {
    const calls: (readonly [string, number, string | number])[] = [];
    const list = [
      line(800, 1, 800, START_A),
      line(5000, 800, 5000, START_A),
      line(5100, 5000, 5100, START_A),
      line(5200, 800, 5200, START_A),
      line(5300, 5200, 5300, START_A),
      line(6000, 1, 6000, START_A),
      line(6100, 6000, 6100, START_A),
    ].join('\n');
    const host = hostOf([5000, 5200], list, calls);
    expect(endLiveGroups(host, 100)).toBe(2);
    const kills = calls.filter(([, , signal]) => signal === 'SIGKILL');
    expect(kills).toStrictEqual([
      ['group', 5000, 'SIGKILL'],
      ['group', 5200, 'SIGKILL'],
      ['pid', 5100, 'SIGKILL'],
      ['pid', 5300, 'SIGKILL'],
    ]);
    const none = hostOf([], list, []);
    expect(endLiveGroups(none, 100)).toBe(0);
  });

  it('[ADX-25] the end of the live groups of the real exec ends a running command and its child in a group of its own (exceptional)', async () => {
    const running = runOp(execOf({}, { killGrace: GRACE })(spawner('forced', SLEEP_FOREVER)));
    expect(await until(() => written('forced'))).toBe(true);
    expect(endLiveExecGroups(FORCE_BOUND)).toBe(1);
    expect(await until(() => !isAlive(pidOf('forced')))).toBe(true);
    expect(valueOf(await running).code).toBe(1);
  });
});
