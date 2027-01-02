import { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fakeClock, panic } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  ProcessLaunchFailed,
  SPAWN_FAILED,
  spawnProcess as spawnResult,
} from '../src/airlocks/spawn-process.ts';
import type { SpawnedProcess, SpawnProcessInput } from '../src/airlocks/spawn-process.ts';

function launched(result: ReturnType<typeof spawnResult>): SpawnedProcess {
  expect(result.kind).toBe('ok');
  return result.kind === 'ok' ? result.value : panic(result);
}

function spawnProcess(input: SpawnProcessInput): SpawnedProcess {
  return launched(spawnResult(input));
}

describe('spawn process: unit tests generated from this BDD description: Given a child node process started in a temp folder, When it exits, is ended by a signal or is asked to stop, Then the end carries the code or the signal and the time it lived, and term reaches only that child', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-spawn-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const nodeEntry = (script: string): readonly [string, ...string[]] => [
    process.execPath,
    '-e',
    script,
  ];

  it('[ADSY-01] the exit code, the args and the env of the child reach it, and the end carries the time it lived (valid)', async () => {
    let starts = 0;
    const spawned = spawnProcess({
      onSpawn: () => {
        starts += 1;
      },
      entry: nodeEntry(
        'process.exit(process.argv[1] === "a" && process.env.ADSY_X === "1" ? 7 : 1)',
      ),
      args: ['a'],
      env: { ADSY_X: '1', PATH: process.env['PATH'] ?? '' },
    });
    const end = await spawned.done;
    expect(starts).toBe(1);
    expect(end.code).toBe(7);
    expect(end.signal).toBeNull();
    expect(end.livedMs).toBeGreaterThanOrEqual(0);
  });

  it('[ADSY-02] a child that is ended by a signal gives code null and the signal name (exceptional)', async () => {
    const spawned = spawnProcess({
      entry: nodeEntry('process.kill(process.pid, "SIGKILL"); setTimeout(() => undefined, 5000)'),
      args: [],
      env: {},
    });
    const end = await spawned.done;
    expect(end.code).toBeNull();
    expect(end.signal).toBe('SIGKILL');
  });

  it('[ADSY-03] term sends SIGTERM to that child once, and a term after the end does nothing (exceptional)', async () => {
    const spawned = spawnProcess({
      entry: nodeEntry('setInterval(() => undefined, 1000)'),
      args: [],
      env: {},
    });
    spawned.term();
    spawned.term();
    const end = await spawned.done;
    expect(end.signal).toBe('SIGTERM');
    spawned.term();
  });

  it('[ADSY-10] a script outside the cwd receives literal arguments and a non-ASCII path with spaces (valid)', async () => {
    const script = path.join(folder, 'élève target.mjs');
    writeFileSync(script, 'process.exit(process.argv[2] === "$HOME *" ? 0 : 1)');
    const child = spawnProcess({ entry: [process.execPath, script], args: ['$HOME *'], env: {} });
    expect((await child.done).code).toBe(0);
  });

  it('[ADSY-04] a program that does not exist ends with the spawn-failed signal and no code (invalid)', async () => {
    let starts = 0;
    const spawned = spawnProcess({
      onSpawn: () => {
        starts += 1;
      },
      entry: [path.join(folder, 'missing-program')],
      args: [],
      env: {},
    });
    const end = await spawned.done;
    expect(starts).toBe(0);
    expect(end).toStrictEqual({ code: null, signal: SPAWN_FAILED, livedMs: end.livedMs });
  });
});

describe('process observation: unit tests generated from this BDD description: Given a process, When control fails, Then ownership lasts until close', () => {
  const input: SpawnProcessInput = { entry: ['fake'], args: [], env: {} };

  it('[ADSY-05] EPERM during SIGTERM does not report a launch failure (exceptional)', async () => {
    const child = new ChildProcess();
    child.kill = () => {
      child.emit('error', new Error('EPERM'));
      return false;
    };
    let errors = 0;
    const made = launched(
      spawnResult(
        {
          ...input,
          onControlError: () => {
            errors += 1;
          },
        },
        () => child,
      ),
    );
    child.emit('spawn');
    let closed = false;
    const ending = (async () => {
      const end = await made.done;
      closed = true;
      return end;
    })();
    if (!made.term()) errors += 1;
    expect(errors).toBe(1);
    await Promise.resolve();
    expect(closed).toBe(false);
    child.emit('close', 0, null);
    expect((await ending).code).toBe(0);
  });

  it('[ADSY-06] errors after launch never release ownership and exit disables SIGTERM before close (exceptional)', async () => {
    const clock = fakeClock();
    const child = new ChildProcess();
    let errors = 0;
    let kills = 0;
    child.kill = () => {
      kills += 1;
      return true;
    };
    const made = launched(
      spawnResult(
        {
          ...input,
          clock,
          onControlError: () => {
            errors += 1;
          },
        },
        () => child,
      ),
    );
    child.emit('spawn');
    child.emit('error', new Error('one'));
    child.emit('error', new Error('two'));
    expect(errors).toBe(2);
    child.emit('exit', 7, null);
    made.term();
    expect(kills).toBe(0);
    await clock.advance(42);
    child.emit('close', 7, null);
    expect(await made.done).toStrictEqual({ code: 7, signal: null, livedMs: 42 });
    expect(child.eventNames()).toStrictEqual([]);
  });

  it('[ADSY-07] rejected and throwing kills each allow only one attempt and still observe close (exceptional)', async () => {
    for (const throws of [false, true]) {
      const child = new ChildProcess();
      let kills = 0;
      child.kill = () => {
        kills += 1;
        if (throws) return panic(new Error('denied'));
        return false;
      };
      const made = launched(spawnResult(input, () => child));
      child.emit('spawn');
      expect(made.term()).toBe(false);
      made.term();
      expect(kills).toBe(1);
      child.emit('close', 0, null);
      expect((await made.done).code).toBe(0);
    }
  });

  it('[ADSY-08] pre-spawn error is definitive even before close (invalid)', async () => {
    const child = new ChildProcess();
    const made = launched(spawnResult(input, () => child));
    child.emit('error', new Error('ENOENT'));
    const end = await made.done;
    expect(end.signal).toBe(SPAWN_FAILED);
    child.emit('close', -2, null);
    expect(await made.done).toBe(end);
    expect(child.eventNames()).toStrictEqual([]);
  });

  it('[ADSY-09] synchronous launch exception becomes a sanitized typed failure (invalid)', () => {
    const failed = spawnResult(input, () => {
      return panic(new Error('private data'));
    });
    expect(failed.kind).toBe('failure');
    if (failed.kind === 'failure') {
      expect(failed.error).toBeInstanceOf(ProcessLaunchFailed);
      expect(failed.error.message).not.toContain('private data');
    }
  });
});
