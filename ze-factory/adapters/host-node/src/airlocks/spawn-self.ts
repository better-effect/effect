import { spawn } from 'node:child_process';
import process from 'node:process';
import { DEFAULT_CLOCK, settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

export interface ChildEnd {
  readonly code: number | null;
  readonly signal: string | null;
  readonly livedMs: number;
}

export interface SpawnSelfInput {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly entry?: readonly string[];
}

export interface SpawnedSelf {
  readonly done: Promise<ChildEnd>;
  readonly term: () => void;
}

export const SPAWN_FAILED = 'spawn-failed';

export function spawnSelf(input: SpawnSelfInput): SyncResult<SpawnedSelf, never> {
  return settleSync((): SpawnedSelf => {
    const script = process.argv[1];
    const own = [process.execPath, ...process.execArgv, ...(script === undefined ? [] : [script])];
    const [command = process.execPath, ...prefix] = input.entry ?? own;
    const monotonicNow = (): number => DEFAULT_CLOCK.monotonic?.() ?? DEFAULT_CLOCK.now();
    const startedAt = monotonicNow();
    const lived = (): number => Math.max(0, Math.round(monotonicNow() - startedAt));
    const child = spawn(command, [...prefix, ...input.args], {
      env: { ...input.env },
      stdio: 'inherit',
      detached: false,
    });
    let ended = false;
    let termed = false;
    const done = new Promise<ChildEnd>((resolve) => {
      child.once('error', () => {
        if (ended) return;
        ended = true;
        resolve({ code: null, signal: SPAWN_FAILED, livedMs: lived() });
      });
      child.once('close', (code, signal) => {
        if (ended) return;
        ended = true;
        resolve({ code, signal, livedMs: lived() });
      });
    });
    return {
      done,
      term: () => {
        if (ended || termed) return;
        termed = true;
        settleSync(() => child.kill('SIGTERM'));
      },
    };
  });
}
