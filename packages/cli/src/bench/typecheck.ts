import type { Ports } from '../ports.ts';
import { tscCommand } from '../repair.ts';
import { MAX_RERUNS, series } from './stats.ts';
import type { Series } from './stats.ts';
import { BenchError } from './types.ts';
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

/** Tsconfig used on both sides, relative to the worktree. */
const TSCONFIG = 'tsconfig.json';

function numberAfter(text: string, label: string, suffix: string): number | undefined {
  const match = new RegExp(`^${label}:\\s+([\\d,.]+)${suffix}\\s*$`, 'm').exec(text);
  const value = match?.[1];
  return value === undefined ? undefined : Number(value.replaceAll(',', ''));
}

/** Reads the block printed by `--extendedDiagnostics`; a text without it throws a `BenchError` coded `typecheck/no-diagnostics` (exit 7). */
export function parseExtendedDiagnostics(text: string): TypecheckStats {
  const files = numberAfter(text, 'Files', '');
  const types = numberAfter(text, 'Types', '');
  const instantiations = numberAfter(text, 'Instantiations', '');
  const memoryKb = numberAfter(text, 'Memory used', 'K');
  const check = numberAfter(text, 'Check time', 's');
  const total = numberAfter(text, 'Total time', 's');
  if (
    files === undefined ||
    types === undefined ||
    instantiations === undefined ||
    memoryKb === undefined ||
    check === undefined ||
    total === undefined
  ) {
    throw new BenchError(
      'typecheck/no-diagnostics',
      7,
      'the compiler output has no --extendedDiagnostics block',
    );
  }
  return {
    files,
    types,
    instantiations,
    memoryKb,
    checkTimeMs: Math.round(check * 1000),
    totalTimeMs: Math.round(total * 1000),
  };
}

interface Round {
  readonly stats: readonly TypecheckStats[];
  readonly typeErrors: boolean;
}

async function runRound(side: Worktree, runs: number, ports: Ports): Promise<Round> {
  const { command, args } = tscCommand(side.path);
  const stats: TypecheckStats[] = [];
  let typeErrors = false;
  for (let index = 0; index < runs; index += 1) {
    const result = await ports.exec.run(
      command,
      [...args, '--noEmit', '--extendedDiagnostics', '-p', TSCONFIG],
      side.path,
    );
    if (result.code !== 0) typeErrors = true;
    stats.push(parseExtendedDiagnostics(`${result.stdout}\n${result.stderr}`));
  }
  return { stats, typeErrors };
}

function medianOf(values: readonly number[]): number {
  return series(values, '').median;
}

/** Runs `tsc --noEmit --extendedDiagnostics -p <tsconfig>` `runs` times in `side`; a noisy round is measured again up to twice. */
export async function measureTypecheck(
  side: Worktree,
  runs: number,
  ports: Ports,
): Promise<TypecheckSeries> {
  let round = await runRound(side, runs, ports);
  let check = series(
    round.stats.map((entry) => entry.checkTimeMs),
    'ms',
  );
  for (let rerun = 0; rerun < MAX_RERUNS && check.noisy; rerun += 1) {
    round = await runRound(side, runs, ports);
    check = series(
      round.stats.map((entry) => entry.checkTimeMs),
      'ms',
    );
  }
  const pick = (read: (entry: TypecheckStats) => number): number => medianOf(round.stats.map(read));
  return {
    checkTime: check,
    totalTime: series(
      round.stats.map((entry) => entry.totalTimeMs),
      'ms',
    ),
    memoryKb: pick((entry) => entry.memoryKb),
    types: pick((entry) => entry.types),
    instantiations: pick((entry) => entry.instantiations),
    files: pick((entry) => entry.files),
    typeErrors: round.typeErrors,
  };
}
