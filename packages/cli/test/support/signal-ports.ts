import type { PolishRequest } from '../../src/polish.ts';
import type { ExecResult } from '../../src/ports.ts';

export interface SignalOptions {
  readonly signal?: AbortSignal;
}

export interface SignalExecOptions extends SignalOptions {
  readonly maxBuffer?: number;
}

export interface SignalExec {
  run: (
    command: string,
    args: readonly string[],
    cwd: string,
    options?: SignalExecOptions,
  ) => Promise<ExecResult>;
}

export interface SignalGit {
  isClean: (cwd: string, options?: SignalOptions) => Promise<boolean>;
  headSha: (cwd: string, options?: SignalOptions) => Promise<string>;
}

export interface SignalRequest extends PolishRequest {
  readonly signal?: AbortSignal;
}
