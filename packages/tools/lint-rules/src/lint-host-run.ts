import { spawnSync } from 'node:child_process';
import { stderr } from 'node:process';
import { stripVTControlCharacters } from 'node:util';

export const HOST_CRASH_RETRIES = 1;
export const HOST_MAX_BUFFER_BYTES: number = 64 * 1024 * 1024;
export const HOST_STDERR_TAIL_CHARS = 500;
export const HOST_OUTPUT_TAIL_CHARS = 300;
export const RETRYABLE_SPAWN_ERRORS: readonly string[] = Object.freeze(['EAGAIN', 'ENOMEM']);
export const RETRYABLE_CRASH_SIGNALS: readonly string[] = Object.freeze([
  'SIGKILL',
  'SIGABRT',
  'SIGSEGV',
  'SIGBUS',
]);

const UNKNOWN_ERROR_CODE = 'UNKNOWN';
const EMPTY_OUTPUT = '(empty)';

export interface HostCommand {
  readonly bin: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly label: string;
}

export interface HostAttempt {
  readonly status: number | null;
  readonly signal: string | null;
  readonly errorCode: string | undefined;
  readonly stdout: string;
  readonly stderr: string;
}

export interface HostRunResult extends HostAttempt {
  readonly attempts: number;
  readonly crash: string | undefined;
}

export type SpawnHost = (command: HostCommand) => HostAttempt;

export interface RunLintHostOptions {
  readonly spawn?: SpawnHost;
  readonly log?: (line: string) => void;
}

export interface HostExpectation {
  readonly status: number;
  readonly attempts?: number;
  readonly diagnostic?: RegExp;
}

function errorCodeOf(error: Error | undefined): string | undefined {
  if (error === undefined) return undefined;
  const code: unknown = 'code' in error ? error.code : undefined;
  return typeof code === 'string' && code !== '' ? code : UNKNOWN_ERROR_CODE;
}

function textOf(output: unknown): string {
  return typeof output === 'string' ? output : '';
}

function spawnHostSync(command: HostCommand): HostAttempt {
  const result = spawnSync(command.bin, [...command.args], {
    cwd: command.cwd,
    encoding: 'utf8',
    maxBuffer: HOST_MAX_BUFFER_BYTES,
  });
  return {
    status: result.status,
    signal: result.signal,
    errorCode: errorCodeOf(result.error),
    stdout: textOf(result.stdout),
    stderr: textOf(result.stderr),
  };
}

function writeLine(line: string): void {
  stderr.write(`${line}\n`);
}

function describeCrash(attempt: HostAttempt): string | undefined {
  if (attempt.errorCode !== undefined) return `spawn ${attempt.errorCode}`;
  if (attempt.status !== null) return undefined;
  return attempt.signal === null ? 'no exit status' : `signal ${attempt.signal}`;
}

function isLoadCrash(attempt: HostAttempt): boolean {
  if (attempt.status !== null) return false;
  if (attempt.errorCode !== undefined) return RETRYABLE_SPAWN_ERRORS.includes(attempt.errorCode);
  return attempt.signal !== null && RETRYABLE_CRASH_SIGNALS.includes(attempt.signal);
}

function crashLine(command: HostCommand, attempt: HostAttempt, outcome: string): string {
  const stderrTail = attempt.stderr.slice(-HOST_STDERR_TAIL_CHARS);
  const tail = stderrTail !== '' ? stderrTail : EMPTY_OUTPUT;
  return `lint-host: ${command.label} ${outcome}. stderr: ${tail}`;
}

export function runLintHost(command: HostCommand, options: RunLintHostOptions = {}): HostRunResult {
  const spawn = options.spawn ?? spawnHostSync;
  const log = options.log ?? writeLine;
  let attempt = spawn(command);
  let crash = describeCrash(attempt);
  let attempts = 1;
  while (crash !== undefined && attempts <= HOST_CRASH_RETRIES && isLoadCrash(attempt)) {
    log(crashLine(command, attempt, `crashed (${crash}), retrying once`));
    attempt = spawn(command);
    crash = describeCrash(attempt);
    attempts += 1;
  }
  if (attempts > 1 && crash !== undefined) {
    log(crashLine(command, attempt, `crashed again (${crash}), not retrying`));
  }
  return { ...attempt, attempts, crash };
}

function crashProblem(run: HostRunResult): string | undefined {
  return run.crash === undefined ? undefined : `crashed: ${run.crash}`;
}

function statusProblem(run: HostRunResult, expected: HostExpectation): string | undefined {
  if (run.status === expected.status) return undefined;
  const actual = run.status === null ? 'none' : String(run.status);
  return `exit status ${actual}, expected ${String(expected.status)}`;
}

function attemptsProblem(run: HostRunResult, expected: HostExpectation): string | undefined {
  if (expected.attempts === undefined || run.attempts === expected.attempts) return undefined;
  return `attempts ${String(run.attempts)}, expected ${String(expected.attempts)}`;
}

function diagnosticProblem(run: HostRunResult, expected: HostExpectation): string | undefined {
  const { diagnostic } = expected;
  if (diagnostic === undefined) return undefined;
  const output = stripVTControlCharacters(`${run.stdout}\n${run.stderr}`).trim();
  if (output.search(diagnostic) !== -1) return undefined;
  const outputTail = output.slice(-HOST_OUTPUT_TAIL_CHARS);
  const tail = outputTail !== '' ? outputTail : EMPTY_OUTPUT;
  return `output does not match ${String(diagnostic)}: ${tail}`;
}

export function hostRunProblems(run: HostRunResult, expected: HostExpectation): readonly string[] {
  return [
    crashProblem(run),
    statusProblem(run, expected),
    attemptsProblem(run, expected),
    diagnosticProblem(run, expected),
  ].filter((problem) => problem !== undefined);
}
