import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { airlockSync, DEFAULT_CLOCK, NamedError, ok, settleSync } from '@better-effect/kernel';
import type { Clock, SyncResult } from '@better-effect/kernel';

export interface ChildEnd {
  readonly code: number | null;
  readonly signal: string | null;
  readonly livedMs: number;
}

export interface SpawnProcessInput {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly entry: readonly [string, ...string[]];
  readonly clock?: Clock;
  readonly onSpawn?: () => void;
  readonly onControlError?: () => void;
}

export interface SpawnedProcess {
  readonly done: Promise<ChildEnd>;
  readonly term: () => boolean;
}

export class ProcessLaunchFailed extends NamedError('ProcessLaunchFailed') {}
export const SPAWN_FAILED = 'spawn-failed';

type Launch = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export function spawnProcess(
  input: SpawnProcessInput,
  launch: Launch = spawn,
): SyncResult<SpawnedProcess, ProcessLaunchFailed> {
  const [command, ...prefix] = input.entry;
  const clock = input.clock ?? DEFAULT_CLOCK;
  const monotonicNow = (): number => clock.monotonic?.() ?? clock.now();
  const startedAt = monotonicNow();
  const lived = (): number => Math.max(0, Math.round(monotonicNow() - startedAt));
  const launched = airlockSync(
    () =>
      launch(command, [...prefix, ...input.args], {
        env: { ...input.env },
        stdio: 'inherit',
        detached: false,
        shell: false,
      }),
    () => new ProcessLaunchFailed(),
  );
  if (launched.kind !== 'ok') return launched;
  return observe(launched.value, lived, input);
}

function observe(
  child: ChildProcess,
  lived: () => number,
  input: SpawnProcessInput,
): SyncResult<SpawnedProcess, never> {
  const { promise: done, resolve } = Promise.withResolvers<ChildEnd>();
  let phase: 'launching' | 'running' | 'failed' | 'exited' | 'closed' = 'launching';
  let requested = false;
  let sending = false;
  let denied = false;
  const spawned = (): void => {
    if (phase !== 'launching') return;
    phase = 'running';
    input.onSpawn?.();
  };
  const exited = (): void => {
    if (phase !== 'failed') phase = 'exited';
  };
  const failed = (): void => {
    if (sending) {
      denied = true;
    } else if (phase === 'launching') {
      phase = 'failed';
      resolve({ code: null, signal: SPAWN_FAILED, livedMs: lived() });
    } else if (phase === 'running' || phase === 'exited') {
      input.onControlError?.();
    }
  };
  child.on('error', failed);
  child.once('spawn', spawned);
  child.once('exit', exited);
  child.once('close', (code, signal) => {
    child.off('error', failed);
    child.off('spawn', spawned);
    child.off('exit', exited);
    if (phase !== 'failed') resolve({ code, signal, livedMs: lived() });
    phase = 'closed';
  });
  return ok({
    done,
    term: () => {
      if (requested || (phase !== 'launching' && phase !== 'running')) return true;
      requested = true;
      sending = true;
      const sent = settleSync(() => child.kill('SIGTERM'));
      sending = false;
      return !denied && sent.kind === 'ok' && sent.value;
    },
  });
}
