import { join } from 'node:path';
import { writeAtomic } from './atomic-write.ts';
import type { EntryMap } from './bench/bundle.ts';
import { resolveBenchEntries } from './bench/entry.ts';
import { DEFAULT_HARNESS_RUNS, runHarness } from './harness.ts';
import { BenchError } from './bench/types.ts';
import { ExitCode } from './exit-codes.ts';
import type { Io } from './ports.ts';
import { REPORT_DIR } from './report.ts';
import { addBeforeWorktree, removeWorktree } from './worktree.ts';

/** Options of `better-effect bench`. */
export interface BenchOptions {
  readonly runs: number;
  readonly gate: boolean;
  /** Source file to bundle, from `--entry <path>`; detected when absent. */
  readonly entry?: string;
}

/** Result of reading the arguments of `better-effect bench`. */
export type ParsedBenchArgs =
  | { readonly ok: true; readonly options: BenchOptions }
  | { readonly ok: false; readonly message: string };

/** Reads `--runs <n>`, `--gate` and `--entry <path>`; anything else is a usage error. */
export function parseBenchArgs(args: readonly string[]): ParsedBenchArgs {
  let runs = DEFAULT_HARNESS_RUNS;
  let gate = false;
  let entry: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--gate') gate = true;
    else if (arg === '--runs') {
      index += 1;
      const value = Number(args[index]);
      if (!Number.isInteger(value) || value < 1) {
        return { ok: false, message: 'Option --runs needs a whole number of at least 1.' };
      }
      runs = value;
    } else if (arg === '--entry') {
      index += 1;
      const value = args[index];
      if (value === undefined || value === '' || value.startsWith('--')) {
        return {
          ok: false,
          message: 'Option --entry needs a source file path, for example --entry src/app.ts.',
        };
      }
      entry = value;
    } else {
      return {
        ok: false,
        message: `Unknown option: ${String(arg)}. Usage: better-effect bench [--runs <n>] [--gate] [--entry <path>]`,
      };
    }
  }
  return { ok: true, options: { runs, gate, ...(entry === undefined ? {} : { entry }) } };
}

/** Measures HEAD (a temporary worktree) against the working tree, writes `be-migration/harness.json` and returns the harness exit code. */
export async function runBenchCommand(args: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseBenchArgs(args);
  if (!parsed.ok) {
    io.err(`${parsed.message}\n`);
    return ExitCode.USAGE;
  }
  let entries: EntryMap;
  try {
    entries = await resolveBenchEntries(io.cwd, parsed.options.entry, io);
  } catch (cause) {
    io.err(`better-effect bench: ${cause instanceof Error ? cause.message : String(cause)}\n`);
    return cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL;
  }
  let before: Awaited<ReturnType<typeof addBeforeWorktree>> | undefined;
  try {
    before = await addBeforeWorktree(io.cwd, io);
    const result = await runHarness(
      before,
      { path: io.cwd, gitSha: await io.git.headSha(io.cwd) },
      {
        runs: parsed.options.runs,
        gate: parsed.options.gate,
        measures: { readEntries: () => Promise.resolve(entries) },
      },
      io,
    );
    const path = join(io.cwd, REPORT_DIR, 'harness.json');
    await writeAtomic(io, path, `${JSON.stringify(result, null, 2)}\n`);
    io.out(`harness written to ${path}; exit code ${String(result.exitCode)}\n`);
    return result.exitCode;
  } catch (cause) {
    io.err(`better-effect bench: ${cause instanceof Error ? cause.message : String(cause)}\n`);
    return cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL;
  } finally {
    if (before !== undefined) await removeWorktree(io.cwd, before.root, io);
  }
}
