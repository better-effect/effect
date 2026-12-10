import { NamedError } from '@better-effect/core';

export interface Worktree {
  readonly path: string;
  readonly gitSha: string;
}

export class BenchError extends NamedError('BenchError')<{
  readonly code: string;
  readonly exitCode: 2 | 4 | 7;
  readonly message: string;
}> {
  constructor(code: string, exitCode: 2 | 4 | 7, message: string) {
    super({ code, exitCode, message });
  }

  override toString(): string {
    return `${this.name}: ${this.message}`;
  }
}
