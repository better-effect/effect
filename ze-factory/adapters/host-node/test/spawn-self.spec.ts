import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { unreachable } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { SPAWN_FAILED, spawnSelf as spawnResult } from '../src/airlocks/spawn-self.ts';
import type { SpawnedSelf, SpawnSelfInput } from '../src/airlocks/spawn-self.ts';

function spawnSelf(input: SpawnSelfInput): SpawnedSelf {
  const made = spawnResult(input);
  return made.kind === 'ok' ? made.value : unreachable('the spawn failed');
}

describe('spawn self: unit tests generated from this BDD description: Given a child node process started in a temp folder, When it exits, is ended by a signal or is asked to stop, Then the end carries the code or the signal and the time it lived, and term reaches only that child', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-spawn-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const nodeEntry = (script: string): readonly string[] => [process.execPath, '-e', script];

  it('[ADSY-01] the exit code, the args and the env of the child reach it, and the end carries the time it lived (valid)', async () => {
    const spawned = spawnSelf({
      entry: nodeEntry(
        'process.exit(process.argv[1] === "a" && process.env.ADSY_X === "1" ? 7 : 1)',
      ),
      args: ['a'],
      env: { ADSY_X: '1', PATH: process.env['PATH'] ?? '' },
    });
    const end = await spawned.done;
    expect(end.code).toBe(7);
    expect(end.signal).toBeNull();
    expect(end.livedMs).toBeGreaterThanOrEqual(0);
  });

  it('[ADSY-02] a child that is ended by a signal gives code null and the signal name (exceptional)', async () => {
    const spawned = spawnSelf({
      entry: nodeEntry('process.kill(process.pid, "SIGKILL"); setTimeout(() => undefined, 5000)'),
      args: [],
      env: {},
    });
    const end = await spawned.done;
    expect(end.code).toBeNull();
    expect(end.signal).toBe('SIGKILL');
  });

  it('[ADSY-03] term sends SIGTERM to that child once, and a term after the end does nothing (exceptional)', async () => {
    const spawned = spawnSelf({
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

  it('[ADSY-04] a program that does not exist ends with the spawn-failed signal and no code (invalid)', async () => {
    const spawned = spawnSelf({
      entry: [path.join(folder, 'missing-program')],
      args: [],
      env: {},
    });
    const end = await spawned.done;
    expect(end).toStrictEqual({ code: null, signal: SPAWN_FAILED, livedMs: end.livedMs });
  });
});
