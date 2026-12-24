import { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, panic, run as runOp, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { NO_DENIED } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { execOf } from '../src/airlocks/exec.ts';
import { execCall } from '../src/airlocks/exec-call.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';

const POLL = 20;
const WAIT = 5000;
const LIMIT = 15_000;
const GRACE = 200;
const LEADER = 4242;
const TEST_MS = 30_000;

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
    rmSync(folder, { recursive: true, force: true });
  });

  const pidOf = (file: string): number => Number(readFileSync(file, 'utf8').trim());
  const fileHolds = (file: string): boolean =>
    existsSync(file) && readFileSync(file, 'utf8') !== '';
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

  it(
    '[ADX-26] a log file in a folder that is gone fails the exec as failed with the log named, and the runner does not crash (exceptional)',
    async () => {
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
    },
    TEST_MS,
  );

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

  it(
    '[ADX-29] a gate whose leader exits while a descendant holds the pipe ends that descendant, and the exec returns the exit of the leader (valid)',
    async () => {
      const pidFile = path.join(folder, 'grand');
      const result = await runOp(
        execOf(
          {},
          { killGrace: GRACE },
        )({
          ...sh(`sleep 600 & echo $! > ${pidFile}; echo hi`),
          gate: 'preflight',
        }),
      );
      expect(valueOf(result)).toStrictEqual({ code: 0, stdout: 'hi\n', stderr: '' });
      expect(fileHolds(pidFile)).toBe(true);
      expect(await until(() => !isAlive(pidOf(pidFile)))).toBe(true);
    },
    TEST_MS,
  );

  it(
    '[ADX-30] a heavy exec ends a descendant that ignores SIGTERM with SIGKILL after the grace (exceptional)',
    async () => {
      const pidFile = path.join(folder, 'grand');
      const script = `(trap '' TERM; sleep 600) & echo $! > ${pidFile}; echo hi`;
      const result = await runOp(execOf({}, { killGrace: GRACE })({ ...sh(script), heavy: true }));
      expect(valueOf(result).code).toBe(0);
      expect(await until(() => !isAlive(pidOf(pidFile)))).toBe(true);
    },
    TEST_MS,
  );

  it(
    '[ADX-31] a plain exec that is neither a gate nor heavy leaves a descendant of its leader alone (valid)',
    async () => {
      const pidFile = path.join(folder, 'grand');
      const result = await runOp(
        execOf({}, { killGrace: GRACE })(sh(`sleep 30 & echo $! > ${pidFile}; echo hi`)),
      );
      expect(valueOf(result).stdout).toBe('hi\n');
      const pid = pidOf(pidFile);
      expect(isAlive(pid)).toBe(true);
      process.kill(pid, 'SIGKILL');
    },
    TEST_MS,
  );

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
    let gone = false;
    const host = hostOf(child, {
      groups,
      pipeGrace: 30,
      signalGroup: (_pid, signal) => {
        calls.push(signal);
        if (signal === 'SIGTERM') gone = true;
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
    await DEFAULT_CLOCK.sleep(10);
    expect(groups.list()).toStrictEqual([LEADER]);
    expect(valueOf(await running).code).toBe(0);
    expect(calls.filter((signal) => signal === 'SIGTERM')).toStrictEqual(['SIGTERM']);
    expect(calls.filter((signal) => signal === 'SIGKILL')).toStrictEqual([]);
    expect(groups.list()).toStrictEqual([]);
  });
});
