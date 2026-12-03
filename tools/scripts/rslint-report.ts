import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import process from 'node:process';

/** Start of the line this script writes to stderr when rslint does not succeed. */
export const REPORT_PREFIX = 'run-rslint:';
/** Module id of the rslint launcher this script starts. */
export const RSLINT_BIN_ID = '@rslint/core/bin';
/** A process ended by signal n is reported as exit status n plus this base. */
export const SIGNAL_EXIT_BASE = 128;
/** Used when rslint cannot be started, or ends with neither a status nor a signal: never success. */
export const UNKNOWN_EXIT_STATUS = 1;
/** The signals that `@rslint/core` 0.10.1's launcher turns into 128 + n when its engine ends by one. */
export const LAUNCHER_ENCODED_SIGNALS: readonly NodeJS.Signals[] = [
  'SIGHUP',
  'SIGINT',
  'SIGQUIT',
  'SIGKILL',
  'SIGTERM',
];

interface End {
  readonly status: number;
  readonly text: string;
}

const isSignal = (value: unknown): value is NodeJS.Signals =>
  typeof value === 'string' && Object.hasOwn(constants.signals, value);

const statusOf = (signal: NodeJS.Signals): number => SIGNAL_EXIT_BASE + constants.signals[signal];

const firstLine = (error: unknown): string =>
  String(error instanceof Error ? error.message : error).split('\n')[0] ?? '';

function hintFor(code: number): string {
  const signal = LAUNCHER_ENCODED_SIGNALS.find((name) => statusOf(name) === code);
  return signal === undefined
    ? ''
    : ` (${String(SIGNAL_EXIT_BASE)} + ${signal}: rslint or its engine was probably ended by that signal)`;
}

function describeEnd(code: unknown, signal: unknown): End {
  if (isSignal(signal)) {
    const status = statusOf(signal);
    return { status, text: `was ended by ${signal} (exit status ${String(status)})` };
  }
  if (typeof code !== 'number') {
    return { status: UNKNOWN_EXIT_STATUS, text: 'ended with neither a status nor a signal' };
  }
  return { status: code, text: `exited with status ${String(code)}${hintFor(code)}` };
}

async function runLauncher(
  args: readonly string[],
  bin: string,
  node: string,
): Promise<End | undefined> {
  try {
    const launcher = createRequire(import.meta.url).resolve(bin);
    const child = spawn(node, [launcher, ...args], { stdio: 'inherit' });
    const ended: unknown[] = await once(child, 'exit');
    const [code, signal] = ended;
    return code === 0 ? undefined : describeEnd(code, signal);
  } catch (error) {
    return { status: UNKNOWN_EXIT_STATUS, text: `could not be started (${firstLine(error)})` };
  }
}

/** Runs the rslint launcher with `args` and resolves with the exit status for this process. */
export async function main(
  args: readonly string[],
  bin: string = RSLINT_BIN_ID,
  node: string = process.execPath,
): Promise<number> {
  const end = await runLauncher(args, bin, node);
  if (end === undefined) return 0;
  const line = `${REPORT_PREFIX} "${['rslint', ...args].join(' ')}" ${end.text}`;
  console.error(line.replaceAll(/\r?\n|\r/gu, ' '));
  return end.status;
}
