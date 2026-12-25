import { ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, panic, run as runOp } from '@better-effect/kernel';
import { NO_DENIED } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { execOf } from '../src/airlocks/exec.ts';
import { execCall } from '../src/airlocks/exec-call.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import {
  endLeftovers,
  failureOf,
  fileHolds,
  isAlive,
  longSleep,
  pidFileIn,
  pidIn,
  until,
  valueOf,
} from './exec-kit.ts';

const LIMIT = 120_000;
const GRACE = 200;
const CHECK_MS = 100;
const LEADER = 4242;

const OUT = new WeakMap<ChildProcess, PassThrough>();

function fakeChild(): ChildProcess {
  const stdout = new PassThrough();
  const child = Object.assign(new ChildProcess(), {
    pid: LEADER,
    stdin: new PassThrough(),
    stdout,
    stderr: new PassThrough(),
  });
  OUT.set(child, stdout);
  return child;
}

describe('supervised exec: unit tests generated from this BDD description: Given a gate or heavy command that writes to a log file or leaves a process behind, When its log cannot be written or its leader exits while a descendant holds the pipes, Then the exec fails as failed with a message about the log and the runner stays alive, a gate or heavy exec ends the process group of the leader after the pipe grace so no orphan stays, a plain exec leaves the group alone, and a group that is already gone gets no signal', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-supervised-'));
  });

  afterEach(() => {
    endLeftovers(folder);
    rmSync(folder, { recursive: true, force: true });
  });

  const asleep = (): string => longSleep(folder).join(' ');
  const sh = (script: string): ExecInput => ({
    command: '/bin/sh',
    args: ['-c', script],
    timeout: LIMIT,
  });

  const hostOf = (child: ChildProcess, overrides: Partial<ExecHost>): ExecHost => ({
    spawn: () => child,
    append: () => undefined,
    processesOf: () => undefined,
    signalPid: () => 'gone',
    signalGroup: () => 'gone',
    ownPid: 1,
    groups: liveGroups(),
    pause: () => undefined,
    ...overrides,
  });

  it('[ADX-26] a log file in a folder that is gone fails the exec as failed with the log named, and the runner does not crash (exceptional)', async () => {
    const logFile = path.join(folder, 'missing', 'gate.log');
    const script = "process.stdout.write('out');setTimeout(() => {}, 30000);";
    const result = await runOp(
      execOf(
        {},
        { killGrace: GRACE },
      )({
        command: process.execPath,
        args: ['-e', script],
        timeout: LIMIT,
        logFile,
        gate: 'preflight',
      }),
    );
    expect(failureOf(result).reason).toBe('failed');
    expect(failureOf(result).message).toBe(
      `${process.execPath}: its log cannot be written: ENOENT: no such file or directory, open '${logFile}'`,
    );
  });

  it('[ADX-27] a log that fails once is not written again, and the exec stops the child once (invalid)', async () => {
    const child = fakeChild();
    const appended: string[] = [];
    const signals: (string | number)[] = [];
    const host = hostOf(child, {
      append: (_file, text) => {
        appended.push(text);
        panic(new Error('ENOSPC: no space left on device'));
      },
      signalGroup: (_pid, signal) => {
        signals.push(signal);
        if (signal === 'SIGTERM') {
          child.emit('exit', null, 'SIGTERM');
          child.emit('close', null, 'SIGTERM');
        }
        return signal === 'SIGTERM' ? 'sent' : 'gone';
      },
    });
    const running = runOp(
      execCall(
        {},
        GRACE,
        { command: 'x', args: [], timeout: LIMIT, logFile: path.join(folder, 'a.log') },
        NO_DENIED,
        host,
      ),
    );
    OUT.get(child)?.write('one');
    OUT.get(child)?.write('two');
    const result = await running;
    expect(failureOf(result).message).toBe(
      'x: its log cannot be written: ENOSPC: no space left on device',
    );
    expect(appended).toStrictEqual(['one']);
    expect(signals.filter((signal) => signal === 'SIGTERM')).toStrictEqual(['SIGTERM']);
  });

  it('[ADX-28] a log that can be written gives the exec as before, with the output in the file (valid)', async () => {
    const logFile = path.join(folder, 'gate.log');
    const result = await runOp(execOf({})({ ...sh('echo logged'), logFile, gate: 'preflight' }));
    expect(valueOf(result).code).toBe(0);
    expect(readFileSync(logFile, 'utf8')).toBe('logged\n');
  });

  it('[ADX-29] a gate whose leader exits while a descendant holds the pipe ends that descendant, and the exec returns the exit of the leader (valid)', async () => {
    const pidFile = pidFileIn(folder, 'grand');
    const result = await runOp(
      execOf(
        {},
        { killGrace: GRACE },
      )({
        ...sh(`${asleep()} & echo $! > ${pidFile}; echo hi`),
        gate: 'preflight',
      }),
    );
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hi\n', stderr: '' });
    expect(fileHolds(pidFile)).toBe(true);
    expect(await until(() => !isAlive(pidIn(pidFile)))).toBe(true);
  });

  it('[ADX-30] a heavy exec ends a descendant that ignores SIGTERM with SIGKILL after the grace (exceptional)', async () => {
    const pidFile = pidFileIn(folder, 'grand');
    const script = `(trap '' TERM; ${asleep()}) & echo $! > ${pidFile}; echo hi`;
    const result = await runOp(execOf({}, { killGrace: GRACE })({ ...sh(script), heavy: true }));
    expect(valueOf(result).code).toBe(0);
    expect(await until(() => !isAlive(pidIn(pidFile)))).toBe(true);
  });

  it('[ADX-31] a plain exec that is neither a gate nor heavy leaves a descendant of its leader alone (valid)', async () => {
    const pidFile = pidFileIn(folder, 'grand');
    const result = await runOp(
      execOf({}, { killGrace: GRACE })(sh(`${asleep()} & echo $! > ${pidFile}; echo hi`)),
    );
    expect(valueOf(result).stdout).toBe('hi\n');
    expect(isAlive(pidIn(pidFile))).toBe(true);
  });

  it('[ADX-50] the cleanup of the specs ends a helper of an exited leader and a command that still runs, and leaves a process of somebody else alone, also when a pid file names it and it sleeps too (exceptional)', async () => {
    const helper = pidFileIn(folder, 'helper');
    const leader = pidFileIn(folder, 'leader');
    const sleeper = spawn('sleep', ['600'], { stdio: 'ignore' });
    const other = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
    try {
      writeFileSync(pidFileIn(folder, 'foreign'), String(sleeper.pid));
      writeFileSync(pidFileIn(folder, 'reused'), String(other.pid));
      await runOp(execOf({})(sh(`${asleep()} & echo $! > ${helper}`)));
      const running = runOp(execOf({})(sh(`echo $$ > ${leader}; ${asleep()}`)));
      expect(await until(() => fileHolds(leader))).toBe(true);
      expect([isAlive(pidIn(helper)), isAlive(pidIn(leader))]).toStrictEqual([true, true]);
      endLeftovers(folder);
      await running;
      expect(await until(() => !isAlive(pidIn(helper)) && !isAlive(pidIn(leader)))).toBe(true);
      expect([sleeper.signalCode, other.signalCode]).toStrictEqual([null, null]);
    } finally {
      sleeper.kill('SIGKILL');
      other.kill('SIGKILL');
    }
  });

  it('[ADX-51] the cleanup asks only about pids in pid files, never about pid 0, pid 1 or the runner, and kills only a command that holds the marker of this test (invalid)', () => {
    const files: Readonly<Record<string, string>> = {
      'works.ready': '4001',
      'zero.pid': '0',
      'init.pid': '1',
      'runner.pid': String(process.pid),
      'parent.pid': String(process.ppid),
      'text.pid': '4002 x',
      'ours.pid': '4003',
      'path.pid': '4004',
      'gone.pid': '4005',
      'foreign.pid': '4006',
    };
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
    const commands = new Map([
      [4003, asleep()],
      [4004, `node -e x ${folder}/path.pid`],
      [4006, longSleep(`${folder}x`).join(' ')],
    ]);
    const asked: number[] = [];
    const killed: number[] = [];
    endLeftovers(folder, {
      commandOf: (pid) => {
        asked.push(pid);
        return commands.get(pid) ?? '';
      },
      kill: (pid) => {
        killed.push(pid);
      },
    });
    expect(asked.toSorted((a, b) => a - b)).toStrictEqual([4003, 4004, 4005, 4006]);
    expect(killed.toSorted((a, b) => a - b)).toStrictEqual([4003, 4004]);
  });

  it('[ADX-32] a gate whose group is already gone after the pipe grace gets no signal, and the group leaves the live list (invalid)', async () => {
    const child = fakeChild();
    const calls: (string | number)[] = [];
    const groups = liveGroups();
    const host = hostOf(child, {
      groups,
      pipeGrace: 30,
      signalGroup: (_pid, signal) => {
        calls.push(signal);
        return 'gone';
      },
    });
    const running = runOp(
      execCall(
        {},
        GRACE,
        { command: 'x', args: [], timeout: LIMIT, gate: 'preflight' },
        NO_DENIED,
        host,
      ),
    );
    child.emit('exit', 0, null);
    expect(groups.list()).toStrictEqual([LEADER]);
    expect(valueOf(await running).code).toBe(0);
    expect(calls.filter((signal) => signal === 'SIGTERM')).toStrictEqual([]);
    expect(groups.list()).toStrictEqual([]);
  });

  it('[ADX-33] a gate whose group is alive after the pipe grace gets SIGTERM once, and stays in the live list until the group is gone (exceptional)', async () => {
    const child = fakeChild();
    const calls: (string | number)[] = [];
    const groups = liveGroups();
    let liveAtSignal: readonly number[] = [];
    let gone = false;
    const host = hostOf(child, {
      groups,
      pipeGrace: 30,
      signalGroup: (_pid, signal) => {
        calls.push(signal);
        if (signal === 'SIGTERM') {
          liveAtSignal = groups.list();
          gone = true;
        }
        return gone && signal === 0 ? 'gone' : 'sent';
      },
    });
    const running = runOp(
      execCall(
        {},
        GRACE,
        { command: 'x', args: [], timeout: LIMIT, gate: 'preflight' },
        NO_DENIED,
        host,
      ),
    );
    child.emit('exit', 0, null);
    expect(valueOf(await running).code).toBe(0);
    expect(liveAtSignal).toStrictEqual([LEADER]);
    expect(calls.filter((signal) => signal === 'SIGTERM')).toStrictEqual(['SIGTERM']);
    expect(calls.filter((signal) => signal === 'SIGKILL')).toStrictEqual([]);
    expect(groups.list()).toStrictEqual([]);
  });

  const stoppedWhile = async (flagAt: 'start' | 'check') => {
    const child = fakeChild();
    const clock = fakeClock();
    const abort = { aborted: flagAt === 'start' };
    let lists = 0;
    const raise = async (): Promise<void> => {
      await clock.sleep(CHECK_MS);
      abort.aborted = true;
    };
    const raised: Promise<void>[] = [];
    const host = hostOf(child, {
      clock,
      processesOf: () => {
        lists += 1;
        if (lists === 1 && flagAt === 'check') raised.push(raise());
        return undefined;
      },
      signalGroup: (_pid, signal) => {
        if (signal === 'SIGTERM') {
          child.emit('exit', null, 'SIGTERM');
          child.emit('close', null, 'SIGTERM');
        }
        return 'gone';
      },
    });
    const input = { command: 'x', args: [], timeout: LIMIT, hang: { checkMs: CHECK_MS }, abort };
    const running = runOp(execCall({}, GRACE, input, NO_DENIED, host));
    await clock.advance(0);
    const atStart = lists;
    await clock.advance(CHECK_MS);
    const atCheck = lists;
    await clock.advance(CHECK_MS + GRACE);
    await Promise.all(raised);
    return { atStart, atCheck, lists, message: failureOf(await running).message };
  };

  it('[ADX-52] a hang check that falls due after the stop flag is up reads no process list, so only the read of the stop itself is left (exceptional)', async () => {
    const seen = await stoppedWhile('check');
    expect([seen.atStart, seen.atCheck, seen.lists]).toStrictEqual([1, 1, 2]);
    expect(seen.message).toBe('x: stopped, the run no longer owns its worktree');
  });

  it('[ADX-53] a command that starts with the stop flag up gets no hang read before its stop (invalid)', async () => {
    const seen = await stoppedWhile('start');
    expect([seen.atStart, seen.lists]).toStrictEqual([0, 1]);
    expect(seen.message).toBe('x: stopped, the run no longer owns its worktree');
  });
});
