/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from '../ports.ts';
import type { Series } from './stats.ts';
import type { Worktree } from './types.ts';

/** The fields of one `tsc --extendedDiagnostics` run that the harness keeps. */
export interface TypecheckStats {
  readonly files: number;
  readonly types: number;
  readonly instantiations: number;
  readonly memoryKb: number;
  /** `Check time`, in milliseconds. */
  readonly checkTimeMs: number;
  /** `Total time`, in milliseconds. */
  readonly totalTimeMs: number;
}

/** The measured series of one side. */
export interface TypecheckSeries {
  readonly checkTime: Series;
  readonly totalTime: Series;
  /** Median over the final round. */
  readonly memoryKb: number;
  readonly types: number;
  readonly instantiations: number;
  readonly files: number;
  /** True when tsc exited non-zero (timings are still reported). */
  readonly typeErrors: boolean;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Reads the block printed by `--extendedDiagnostics`; a text without it throws a `BenchError` coded `typecheck/no-diagnostics` (exit 7). */
export function parseExtendedDiagnostics(_text: string): TypecheckStats {
  return notImplemented();
}

/** Runs `tsc --noEmit --extendedDiagnostics -p <tsconfig>` `runs` times in `side`; a noisy round is measured again up to twice. */
export function measureTypecheck(
  _side: Worktree,
  _runs: number,
  _ports: Ports,
): Promise<TypecheckSeries> {
  return notImplemented();
}
