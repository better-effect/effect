import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isatty } from 'node:tty';
import type { SpawnSyncReturns } from 'node:child_process';
import { airlock, causeOf, err, ok, op, panic, run } from '@better-effect/core';
import type { Airlock, Op, Result } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { errorMessage } from '@better-effect/kernel/guards';

export const CAPTURE_LIMIT = 67_108_864;
export const STANDARD_INPUT = 0;
export const CLOSED_INPUT_CODES: readonly string[] = Object.freeze(['EBADF', 'EAGAIN', 'EOF']);

export interface HookCommandOptions {
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly input?: string;
}

export interface Captured {
  readonly status: number;
  readonly output: string;
}

const failing = (command: string): Airlock<ScriptIoError> =>
  airlock({
    classify: (thrown) =>
      new ScriptIoError({
        message: `${command}: ${errorMessage(thrown)}`,
      }),
    retryOnError: false,
  });

function settled(
  command: string,
  spawned: SpawnSyncReturns<string | null>,
): Result<Captured, ScriptIoError> {
  const { error, status, signal, stdout } = spawned;
  if (error !== undefined) {
    return err(new ScriptIoError({ message: `${command}: ${error.message}` }));
  }
  if (status === null) {
    return err(new ScriptIoError({ message: `${command}: ended by ${String(signal)}` }));
  }
  return ok({ status, output: stdout ?? '' });
}

async function spawnWith(
  command: string,
  args: readonly string[],
  options: HookCommandOptions,
  output: 'inherit' | 'pipe',
): Promise<Result<Captured, ScriptIoError>> {
  const call = failing(command);
  const spawned = await run(
    call(() =>
      spawnSync(command, [...args], {
        cwd: options.cwd,
        env: options.env === undefined ? undefined : { ...options.env },
        input: options.input,
        encoding: 'utf8',
        maxBuffer: CAPTURE_LIMIT,
        stdio: [options.input === undefined ? 'ignore' : 'pipe', output, 'inherit'],
      }),
    ),
  );
  return spawned.kind === 'ok' ? settled(command, spawned.value) : spawned;
}

async function runInherited(
  command: string,
  args: readonly string[],
  options: HookCommandOptions,
): Promise<Result<number, ScriptIoError>> {
  const ended = await spawnWith(command, args, options, 'inherit');
  return ended.kind === 'ok' ? ok(ended.value.status) : ended;
}

async function readStandardInput(): Promise<Result<string, ScriptIoError>> {
  if (isatty(STANDARD_INPUT)) return ok('');
  const call = failing('standard input');
  const read = await run(call(() => readFileSync(STANDARD_INPUT, 'utf8')));
  if (read.kind !== 'failure') return read;
  return CLOSED_INPUT_CODES.some((code) => read.error.message.includes(code)) ? ok('') : read;
}

async function settledOp<A>(
  ended: Promise<Result<A, ScriptIoError>>,
  fail: (error: ScriptIoError) => never,
): Promise<A> {
  const result = await ended;
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? fail(result.error) : panic(causeOf(result));
}

export const runInheritedOp = (
  command: string,
  args: readonly string[],
  options: HookCommandOptions,
): Op<number, ScriptIoError> =>
  op<{ errors: ScriptIoError }>('hook-run-inherited')(async (ctx) =>
    settledOp(runInherited(command, args, options), ctx.fail),
  );

export const runCapturedOp = (
  command: string,
  args: readonly string[],
  options: HookCommandOptions,
): Op<Captured, ScriptIoError> =>
  op<{ errors: ScriptIoError }>('hook-run-captured')(async (ctx) =>
    settledOp(spawnWith(command, args, options, 'pipe'), ctx.fail),
  );

export const readStandardInputOp = (): Op<string, ScriptIoError> =>
  op<{ errors: ScriptIoError }>('hook-read-standard-input')(async (ctx) =>
    settledOp(readStandardInput(), ctx.fail),
  );
