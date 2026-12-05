import { unreachable } from '@better-effect/core';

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

export function runLintHost(command: HostCommand, options?: RunLintHostOptions): HostRunResult {
  return unreachable(`not implemented: runLintHost ${command.label} ${typeof options}`);
}

export function hostRunProblems(run: HostRunResult, expected: HostExpectation): readonly string[] {
  return unreachable(
    `not implemented: hostRunProblems ${String(run.status)} against ${String(expected.status)}`,
  );
}
