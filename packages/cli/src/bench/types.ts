import { notImplemented } from '@better-effect/kernel';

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

export class BenchError {
  declare readonly name: 'BenchError';
  declare readonly code: BenchErrorCode;
  declare readonly exitCode: 2 | 4 | 7;
  declare readonly message: string;
  declare readonly toJSON: () => {
    readonly name: 'BenchError';
    readonly [key: string]: unknown;
  };

  constructor(code: BenchErrorCode, message: string);
  constructor(code: string, exitCode: 2 | 4 | 7, message: string);
  constructor() {
    return notImplemented();
  }

  toString(): string {
    return `${this.name}: ${this.message}`;
  }
}
