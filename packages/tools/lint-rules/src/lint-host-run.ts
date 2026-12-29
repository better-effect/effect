import { notImplemented } from '@better-effect/kernel';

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
export const runLintHost: (command: HostCommand, options?: RunLintHostOptions) => HostRunResult =
  notImplemented;
export const hostRunProblems: (run: HostRunResult, expected: HostExpectation) => readonly string[] =
  notImplemented;
