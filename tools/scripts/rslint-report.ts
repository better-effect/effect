import { constants } from 'node:os';
import process from 'node:process';
import type { Result } from '@better-effect/core';
import { runLauncher } from './airlocks/rslint-io.ts';
import type { LauncherEnd } from './airlocks/rslint-io.ts';
import type { RslintStartError } from './rslint-error.ts';

export const REPORT_PREFIX = 'run-rslint:';
export const RSLINT_BIN_ID = '@rslint/core/bin';
export const SIGNAL_EXIT_BASE = 128;
export const UNKNOWN_EXIT_STATUS = 1;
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

const startFailure = (reason: unknown): End => ({
  status: UNKNOWN_EXIT_STATUS,
  text: `could not be started (${String(reason instanceof Error ? reason.message : reason)})`,
});

function endOf(outcome: Result<LauncherEnd, RslintStartError>): End | undefined {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value.code === 0
        ? undefined
        : describeEnd(outcome.value.code, outcome.value.signal);
    case 'failure':
      return startFailure(outcome.error);
    case 'defect':
      return startFailure(outcome.defect);
    case 'aborted':
      return startFailure(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(
  args: readonly string[],
  bin: string = RSLINT_BIN_ID,
  node: string = process.execPath,
): Promise<number> {
  const end = endOf(await runLauncher(args, bin, node));
  if (end === undefined) return 0;
  const line = `${REPORT_PREFIX} "${['rslint', ...args].join(' ')}" ${end.text}`;
  console.error(line.replaceAll(/\r?\n|\r/gu, ' '));
  return end.status;
}
