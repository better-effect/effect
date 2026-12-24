import { ChildProcess, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { timeout } from '@better-effect/core';
import { fakeClock, run as runOp } from '@better-effect/kernel';
import { ExecError, NO_DENIED } from '@better-effect/zf-model';
import { execOf } from '../src/airlocks/exec.ts';
import { execCall } from '../src/airlocks/exec-call.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { writeStubCommand } from '@better-effect/zf-testkit';
import { failureOf, fileHolds, isAlive, pidIn, runToLimit, until, valueOf } from './exec-kit.ts';

const SHORT = 100;
const GRACE = 200;
const EARLY_TIMER_MS = 5;
const LIMIT = 120_000;
const QUIET_HOST = {
  signalPid: () => 'gone' as const,
  ownPid: 1,
  groups: liveGroups(),
  pause: () => undefined,
};
const tick = (digit: string): string => `4242 1 4242 Mon Dec 22 10:00:00 2026 0:00.0${digit}`;
const TREE =
  '4242 1 4242 Mon Dec 22 10:00:00 2026 0:00.01\n4243 4242 4242 Mon Dec 22 10:00:00 2026 0:00.00';
const SLEEPER =
  "require('node:fs').writeFileSync(process.argv[1], String(process.pid));setTimeout(() => {}, 60000);";
const STUBBORN =
  "process.on('SIGTERM', () => {});require('node:fs').writeFileSync(process.argv[1], String(process.pid));setTimeout(() => {}, 60000);";

describe('exec: unit tests generated from this BDD description: Given a command, When it runs, Then its exit code and output come back as a value, and a time limit or an abort ends the process group of the child with SIGTERM, then SIGKILL, and the exec returns on the exit of the command', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-exec-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const node = (script: string, ...rest: readonly string[]) => ({
    command: process.execPath,
    args: ['-e', script, ...rest],
    timeout: LIMIT,
  });

  it('[ADX-01] a command that exits 0 gives its stdout', async () => {
    const result = await runOp(execOf({})(node("process.stdout.write('hello')")));
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hello', stderr: '' });
  });

  it('[ADX-02] a non-zero exit with stderr is a value, not a failure', async () => {
    const stub = writeStubCommand(folder, [{ match: ['x'], exit: 3, stderr: 'bad' }]);
    const [program = '', ...front] = stub.command;
    const result = await runOp(
      execOf({})({ command: program, args: [...front, 'x'], timeout: LIMIT }),
    );
    expect(valueOf(result)).toStrictEqual({ code: 3, stdout: '', stderr: 'bad' });
    expect(stub.calls()).toStrictEqual([['x']]);
  });

  it('[ADX-03] the env patch removes a variable of the base and turns the colours off with FORCE_COLOR 0', async () => {
    const exec = execOf({ GH_TOKEN: 'secret', KEEP: 'yes' });
    const script =
      "process.stdout.write([process.env.GH_TOKEN, process.env.KEEP, process.env.FORCE_COLOR].join(','))";
    const result = await runOp(exec({ ...node(script), env: { GH_TOKEN: undefined } }));
    expect(valueOf(result).stdout).toBe(',yes,0');
  });

  it('[ADX-03B] a child never gets NO_COLOR beside FORCE_COLOR, from the base or from a patch, so Node prints no warning into stderr (exceptional)', async () => {
    const exec = execOf({ NO_COLOR: '1', FORCE_COLOR: 'true' });
    const script =
      "process.stdout.write([String(process.env.NO_COLOR), process.env.FORCE_COLOR].join(','))";
    const result = await runOp(exec({ ...node(script), env: { NO_COLOR: '1' } }));
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'undefined,0', stderr: '' });
  });

  it('[ADX-04] with a log file the output is appended to it and stdout and stderr are empty', async () => {
    const logFile = path.join(folder, 'run.log');
    const script = "process.stdout.write('out');process.stderr.write('err');";
    const result = await runOp(execOf({})({ ...node(script), logFile }));
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: '', stderr: '' });
    const logged = readFileSync(logFile, 'utf8');
    expect(logged).toContain('out');
    expect(logged).toContain('err');
  });

  it('[ADX-05] a missing program and an empty command fail as not-installed', async () => {
    const missing = await runOp(
      execOf({})({ command: path.join(folder, 'no-such-program'), args: [], timeout: LIMIT }),
    );
    expect(failureOf(missing)).toBeInstanceOf(ExecError);
    expect(failureOf(missing).reason).toBe('not-installed');
    const empty = await runOp(execOf({})({ command: '', args: [], timeout: LIMIT }));
    expect(failureOf(empty).reason).toBe('not-installed');
  });

  it('[ADX-06] a short limit ends the group of a sleeping child and its pid is gone', async () => {
    const pidFile = path.join(folder, 'pid');
    const result = await runToLimit(execOf({})(node(SLEEPER, pidFile)), LIMIT, () =>
      fileHolds(pidFile),
    );
    expect(failureOf(result).reason).toBe('timeout');
    const pid = pidIn(pidFile);
    expect(await until(() => !isAlive(pid))).toBe(true);
  });

  it('[ADX-07] an abort of the op ends the child', async () => {
    const pidFile = path.join(folder, 'pid');
    const clock = fakeClock();
    const running = runOp(timeout(execOf({})(node(SLEEPER, pidFile)), SHORT), {}, { clock });
    expect(await until(() => fileHolds(pidFile))).toBe(true);
    const pid = pidIn(pidFile);
    await clock.advance(SHORT);
    const result = await running;
    expect(result.kind).toBe('failure');
    expect(await until(() => !isAlive(pid))).toBe(true);
  });

  it('[ADX-08] a child that ignores SIGTERM gets SIGKILL with its group after the grace', async () => {
    const pidFile = path.join(folder, 'pid');
    let ready = 0;
    const result = await runToLimit(
      execOf({}, { killGrace: GRACE })(node(STUBBORN, pidFile)),
      LIMIT,
      () => {
        ready = Date.now();
        return fileHolds(pidFile);
      },
    );
    expect(failureOf(result).reason).toBe('timeout');
    expect(Date.now() - ready).toBeGreaterThanOrEqual(GRACE - EARLY_TIMER_MS);
    const pid = pidIn(pidFile);
    expect(isAlive(pid)).toBe(false);
  });

  it('[ADX-09] a stop flag that turns true ends the child, and the failure says that the run was stopped', async () => {
    const pidFile = path.join(folder, 'pid');
    const abort = { aborted: false };
    const running = runOp(execOf({})({ ...node(SLEEPER, pidFile), abort }));
    expect(await until(() => fileHolds(pidFile))).toBe(true);
    const pid = pidIn(pidFile);
    abort.aborted = true;
    const result = await running;
    expect(failureOf(result).message).toBe(
      `${process.execPath}: stopped, the run no longer owns its worktree`,
    );
    expect(await until(() => !isAlive(pid))).toBe(true);
  });

  it('[ADX-10] a stop flag that stays false lets the command finish', async () => {
    const result = await runOp(
      execOf({})({ ...node("process.stdout.write('done')"), abort: { aborted: false } }),
    );
    expect(valueOf(result).stdout).toBe('done');
  });

  const sh = (script: string) => ({
    command: '/bin/sh',
    args: ['-c', script],
    timeout: LIMIT,
  });

  it('[ADX-11] a grandchild that holds the pipes is ended with the group at the time limit, and the exec fails as timeout within the grace (exceptional)', async () => {
    const pidFile = path.join(folder, 'grand');
    const result = await runToLimit(
      execOf({}, { killGrace: GRACE })(sh(`sleep 600 & echo $! > ${pidFile}; sleep 600`)),
      LIMIT,
      () => fileHolds(pidFile),
    );
    expect(failureOf(result).reason).toBe('timeout');
    expect(await until(() => !isAlive(pidIn(pidFile)))).toBe(true);
  });

  it('[ADX-12] a grandchild that ignores SIGTERM gets SIGKILL with the group after the grace (exceptional)', async () => {
    const pidFile = path.join(folder, 'grand');
    const result = await runToLimit(
      execOf(
        {},
        { killGrace: GRACE },
      )(sh(`trap '' TERM; sleep 600 & echo $! > ${pidFile}; sleep 600`)),
      LIMIT,
      () => fileHolds(pidFile),
    );
    expect(failureOf(result).reason).toBe('timeout');
    expect(await until(() => !isAlive(pidIn(pidFile)))).toBe(true);
  });

  it('[ADX-13] a normal exit while a grandchild keeps the pipe returns the output 500 ms after the exit and signals nobody (valid)', async () => {
    const pidFile = path.join(folder, 'grand');
    const result = await runOp(execOf({})(sh(`sleep 600 & echo $! > ${pidFile}; echo hi`)));
    expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hi\n', stderr: '' });
    const pid = pidIn(pidFile);
    expect(isAlive(pid)).toBe(true);
    process.kill(pid, 'SIGKILL');
  });

  it('[ADX-14] an abort while a process that left the group holds the pipe ends the exec within the bound and ends that process too (exceptional)', async () => {
    const pidFile = path.join(folder, 'escaped');
    const script =
      "const c=require('node:child_process').spawn('sleep',['600'],{detached:true,stdio:'inherit'});" +
      "require('node:fs').writeFileSync(process.argv[1],String(c.pid));setTimeout(()=>{},60000);";
    const result = await runToLimit(
      execOf({}, { killGrace: GRACE })(node(script, pidFile)),
      LIMIT,
      () => fileHolds(pidFile),
    );
    expect(failureOf(result).reason).toBe('timeout');
    expect(await until(() => !isAlive(pidIn(pidFile)))).toBe(true);
  });

  it('[ADX-15] the command runs in a process group of its own, so a ctrl+c to the runner does not reach it (valid)', async () => {
    const pidFile = path.join(folder, 'pid');
    const abort = { aborted: false };
    const running = runOp(execOf({})({ ...node(SLEEPER, pidFile), abort }));
    expect(await until(() => fileHolds(pidFile))).toBe(true);
    const pid = pidIn(pidFile);
    const group = (of: number): number =>
      Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(of)], { encoding: 'utf8' }).trim());
    expect(group(pid)).toBe(pid);
    expect(group(pid)).not.toBe(group(process.pid));
    abort.aborted = true;
    await running;
  });

  const fakeChild = () =>
    Object.assign(new ChildProcess(), {
      pid: 4242,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });

  const endOf = (child: ChildProcess): void => {
    child.emit('exit', 0, null);
    child.emit('close', 0, null);
  };

  it('[ADX-16] a group that is gone when the grace ends gets no SIGKILL and causes no fault (invalid)', async () => {
    const child = fakeChild();
    const calls: (readonly [number, string | number])[] = [];
    const host: ExecHost = {
      spawn: () => child,
      append: () => undefined,
      processesOf: () => undefined,
      ...QUIET_HOST,
      signalGroup: (pid, signal) => {
        calls.push([pid, signal]);
        if (signal === 'SIGTERM') {
          child.emit('exit', null, 'SIGTERM');
          child.emit('close', null, 'SIGTERM');
          return 'sent';
        }
        return 'gone';
      },
    };
    const input = { command: 'x', args: [], timeout: LIMIT, abort: { aborted: true } };
    const stopped = execCall({}, GRACE, input, NO_DENIED, host);
    expect(failureOf(await runOp(stopped))).toBeInstanceOf(ExecError);
    expect(calls.filter(([, signal]) => signal === 'SIGKILL')).toStrictEqual([]);
    expect(calls.filter(([, signal]) => signal === 'SIGTERM')).toStrictEqual([[4242, 'SIGTERM']]);
  });

  it('[ADX-17] a group whose processes do not change for the check time is ended as a hang, and the exec fails as timeout with the check time named (exceptional)', async () => {
    const result = await runOp(
      execOf({}, { killGrace: GRACE })({ ...sh('sleep 600'), hang: { checkMs: 300 } }),
    );
    expect(failureOf(result).reason).toBe('timeout');
    expect(failureOf(result).message).toBe(
      '/bin/sh: hung: no process of its tree changed in 300 ms',
    );
  });

  it('[ADX-18] a process list that cannot be read, or that changes, is no hang (invalid)', async () => {
    const child = fakeChild();
    const signals: (string | number)[] = [];
    const reads: (string | undefined)[] = [
      undefined,
      undefined,
      ...['1', '2', '3', '4', '5'].map(tick),
    ];
    const host: ExecHost = {
      spawn: () => child,
      append: () => undefined,
      processesOf: () => reads.shift(),
      ...QUIET_HOST,
      signalGroup: (_pid, signal) => {
        signals.push(signal);
        return 'sent';
      },
    };
    const running = runOp(
      execCall(
        {},
        GRACE,
        { command: 'x', args: [], timeout: LIMIT, hang: { checkMs: 100 } },
        NO_DENIED,
        host,
      ),
    );
    expect(await until(() => reads.length === 0)).toBe(true);
    expect(signals).toStrictEqual([]);
    endOf(child);
    expect(valueOf(await running)).toStrictEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('[ADX-19] two equal lists of the group in a row end the group with SIGTERM once (exceptional)', async () => {
    const child = fakeChild();
    const signals: (string | number)[] = [];
    const host: ExecHost = {
      spawn: () => child,
      append: () => undefined,
      processesOf: () => TREE,
      ...QUIET_HOST,
      signalGroup: (_pid, signal) => {
        signals.push(signal);
        if (signal === 'SIGTERM') endOf(child);
        return 'sent';
      },
    };
    const result = await runOp(
      execCall(
        {},
        GRACE,
        { command: 'x', args: [], timeout: LIMIT, hang: { checkMs: 100 } },
        NO_DENIED,
        host,
      ),
    );
    expect(failureOf(result).message).toBe('x: hung: no process of its tree changed in 100 ms');
    expect(signals.filter((signal) => signal === 'SIGTERM')).toStrictEqual(['SIGTERM']);
  });
});
