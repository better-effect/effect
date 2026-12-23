import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, run as runOp, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecOutput } from '@better-effect/zf-ports';
import { execOf } from '../src/airlocks/exec.ts';
import { endLiveExecGroups } from '../src/exec-of.ts';
import { endLiveGroups } from '../src/exec-force.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { parseProcesses, verifiedTargets } from '../src/process-tree.ts';

const POLL = 20;
const WAIT = 5000;
const GRACE = 300;
const BUSY_MS = 3600;
const CHECK_MS = 1200;
const WORK_LIMIT_MS = 2800;
const TEST_MS = 20_000;
const SPAWNER =
  "const c=require('node:child_process').spawn(process.execPath,['-e',process.argv[2]],{detached:true,stdio:'ignore'});" +
  "require('node:fs').writeFileSync(process.argv[1],String(c.pid));setTimeout(()=>{},60000);";
const BUSY = `const end=Date.now()+${String(BUSY_MS)};while(Date.now()<end){}`;
const SLEEP_FOREVER = 'setTimeout(()=>{},60000)';

async function until(condition: () => boolean): Promise<boolean> {
  for (let waited = 0; waited < WAIT; waited += POLL) {
    if (condition()) return true;
    await DEFAULT_CLOCK.sleep(POLL);
  }
  return condition();
}

function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

function failureOf(result: Result<ExecOutput, ExecError>): ExecError {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

function valueOf(result: Result<ExecOutput, ExecError>): ExecOutput {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('exec tree: unit tests generated from this BDD description: Given a command whose work runs in child processes of their own process groups, When the hang check reads the tree and a deadline or an abort ends the command, Then a tree that works is never called hung, and every descendant of the command that is still the same process is ended with it', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-tree-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const pidFile = (name: string): string => path.join(folder, name);
  const pidOf = (name: string): number => Number(readFileSync(pidFile(name), 'utf8').trim());
  const written = (name: string): boolean =>
    existsSync(pidFile(name)) && readFileSync(pidFile(name), 'utf8') !== '';
  const spawner = (name: string, child: string, limit: number) => ({
    command: process.execPath,
    args: ['-e', SPAWNER, pidFile(name), child],
    timeout: limit,
  });

  it(
    '[ADX-20] a leader that idles while its child works in a process group of its own is no hang, and a tree that does nothing is one (valid, exceptional)',
    async () => {
      const working = await runOp(
        execOf(
          {},
          { killGrace: GRACE },
        )({
          ...spawner('busy', BUSY, WORK_LIMIT_MS),
          hang: { checkMs: CHECK_MS },
        }),
      );
      const idle = failureOf(
        await runOp(
          execOf(
            {},
            { killGrace: GRACE },
          )({
            ...spawner('idle', SLEEP_FOREVER, 20_000),
            hang: { checkMs: 600 },
          }),
        ),
      );
      expect(idle.message).toBe(
        `${process.execPath}: hung: no process of its tree changed in 600 ms`,
      );
      expect(failureOf(working).message).toBe(
        `${process.execPath}: no end after ${String(WORK_LIMIT_MS)} ms`,
      );
      expect(await until(() => !isAlive(pidOf('busy')))).toBe(true);
      expect(await until(() => !isAlive(pidOf('idle')))).toBe(true);
    },
    TEST_MS,
  );

  it(
    '[ADX-21] an abort ends a child that left the process group, and nothing of the tree lives after it (exceptional)',
    async () => {
      const abort = { aborted: false };
      const running = runOp(
        execOf({}, { killGrace: GRACE })({ ...spawner('escaped', SLEEP_FOREVER, 60_000), abort }),
      );
      expect(await until(() => written('escaped'))).toBe(true);
      abort.aborted = true;
      expect(failureOf(await running).reason).toBe('failed');
      expect(await until(() => !isAlive(pidOf('escaped')))).toBe(true);
    },
    TEST_MS,
  );

  it('[ADX-22] a deadline that falls into the pipe grace after a normal exit sends no signal, ends nobody and gives the real exit (valid)', async () => {
    const helper = pidFile('helper');
    const started = Date.now();
    const result = await runOp(
      execOf(
        {},
        { killGrace: GRACE, pipeGrace: 3000 },
      )({
        command: '/bin/sh',
        args: ['-c', `sleep 30 & echo $! > ${helper}; sleep 0.3; echo hi`],
        timeout: 1500,
      }),
    );
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hi\n', stderr: '' });
    expect(Date.now() - started).toBeLessThan(12_000);
    const pid = pidOf('helper');
    expect(isAlive(pid)).toBe(true);
    execFileSync('kill', ['-9', String(pid)]);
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

  it(
    '[ADX-25] the end of the live groups of the real exec ends a running command and its child in a group of its own (exceptional)',
    async () => {
      const running = runOp(
        execOf({}, { killGrace: GRACE })(spawner('forced', SLEEP_FOREVER, 30_000)),
      );
      expect(await until(() => written('forced'))).toBe(true);
      expect(endLiveExecGroups(2000)).toBe(1);
      expect(isAlive(pidOf('forced'))).toBe(false);
      expect(valueOf(await running).code).toBe(1);
    },
    TEST_MS,
  );
});
