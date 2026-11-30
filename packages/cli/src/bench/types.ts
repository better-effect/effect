// Shared types of the bench stages (migration-automatic section 7).

/** One side of the before/after comparison: a checked-out worktree of the project. */
export interface Worktree {
  /** Absolute path of the worktree root (where `package.json` is). */
  readonly path: string;
  /** Git SHA the worktree is at. */
  readonly gitSha: string;
}

/** A bench failure that maps to an exit code of the CLI. */
export class BenchError extends Error {
  /** 2 usage or configuration, 4 tests differ, 7 internal (for example a failed build). */
  readonly exitCode: 2 | 4 | 7;
  /** Short machine id such as `runner/unknown` or `build/failed`. */
  readonly code: string;

  constructor(code: string, exitCode: 2 | 4 | 7, message: string) {
    super(message);
    this.name = 'BenchError';
    this.code = code;
    this.exitCode = exitCode;
  }
}
