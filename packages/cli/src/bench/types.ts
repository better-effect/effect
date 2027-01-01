import { NamedError } from '@better-effect/core';

export interface Worktree {
  readonly path: string;
  readonly gitSha: string;
}

type BenchErrorCode =
  | 'entry/missing'
  | 'package/unreadable'
  | 'script/missing'
  | 'runner/unknown'
  | 'build/failed'
  | 'output/unreadable'
  | 'typecheck/no-diagnostics';

export class BenchError extends NamedError('BenchError')<{
  readonly code: BenchErrorCode;
  readonly message: string;
}> {
  constructor(code: BenchErrorCode, message: string) {
    super({ code, message });
  }

  override toString(): string {
    return `${this.name}: ${this.message}`;
  }
}
