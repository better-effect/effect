import { causeOf } from '@better-effect/core';
import { join } from 'node:path';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import type { EntryMap } from './bench/bundle.ts';
import { resolveBenchEntries } from './bench/entry.ts';
import { DEFAULT_HARNESS_RUNS, runHarness } from './harness.ts';
import { BenchError } from './bench/types.ts';
import type { Worktree } from './bench/types.ts';
import { ExitCode } from './exit-codes.ts';
import type { Io } from './ports.ts';
import { REPORT_DIR } from './report.ts';
import { addBeforeWorktree, removeWorktree } from './worktree.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export interface BenchOptions {
  readonly runs: number;
  readonly gate: boolean;
  readonly entry?: string;
}

export type ParsedBenchArgs =
  | { readonly ok: true; readonly options: BenchOptions }
  | { readonly ok: false; readonly message: string };

const RUNS_MESSAGE = 'Option --runs needs a whole number of at least 1.';
const ENTRY_MESSAGE = 'Option --entry needs a source file path, for example --entry src/app.ts.';

interface ArgState {
  runs: number;
  gate: boolean;
  entry: string | undefined;
}

function readBenchArg(
  args: readonly string[],
  index: number,
  state: ArgState,
): number | { readonly message: string } {
  const arg = args[index];
  if (arg === '--gate') {
    state.gate = true;
    return index;
  }
  if (arg === '--runs') {
    const value = Number(args[index + 1]);
    if (!Number.isInteger(value) || value < 1) return { message: RUNS_MESSAGE };
    state.runs = value;
    return index + 1;
  }
  if (arg === '--entry') {
    const value = args[index + 1];
    if (value === undefined || value === '' || value.startsWith('--')) {
      return { message: ENTRY_MESSAGE };
    }
    state.entry = value;
    return index + 1;
  }
  return {
    message: `Unknown option: ${String(arg)}. Usage: better-effect bench [--runs <n>] [--gate] [--entry <path>]`,
  };
}

export function parseBenchArgs(args: readonly string[]): ParsedBenchArgs {
  const state: ArgState = { runs: DEFAULT_HARNESS_RUNS, gate: false, entry: undefined };
  for (let index = 0; index < args.length; index += 1) {
    const next = readBenchArg(args, index, state);
    if (typeof next !== 'number') return { ok: false, message: next.message };
    index = next;
  }
  const { runs, gate, entry } = state;
  return { ok: true, options: { runs, gate, ...(entry === undefined ? {} : { entry }) } };
}

function reportFailure(cause: unknown, io: Io): ExitCode {
  io.err(`better-effect bench: ${errorMessage(cause)}\n`);
  return cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL;
}

async function measureAgainst(
  before: Worktree,
  options: BenchOptions,
  entries: EntryMap,
  io: Io,
): Promise<ExitCode> {
  const result = await runHarness(
    before,
    { path: io.cwd, gitSha: await io.git.headSha(io.cwd) },
    {
      runs: options.runs,
      gate: options.gate,
      measures: { readEntries: async () => await Promise.resolve(entries) },
    },
    io,
  );
  const path = join(io.cwd, REPORT_DIR, 'harness.json');
  await writeAtomic(io, path, `${JSON.stringify(result, null, 2)}\n`);
  io.out(`harness written to ${path}; exit code ${String(result.exitCode)}\n`);
  return result.exitCode;
}

export async function runBenchCommand(args: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseBenchArgs(args);
  if (!parsed.ok) {
    io.err(`${parsed.message}\n`);
    return ExitCode.USAGE;
  }
  const entries = await attempt(async () => resolveBenchEntries(io.cwd, parsed.options.entry, io));
  if (entries.kind !== 'ok') return reportFailure(causeOf(entries), io);
  const before = await attempt(async () => addBeforeWorktree(io.cwd, io));
  if (before.kind !== 'ok') return reportFailure(causeOf(before), io);
  try {
    const measured = await attempt(async () =>
      measureAgainst(before.value, parsed.options, entries.value, io),
    );
    return measured.kind === 'ok' ? measured.value : reportFailure(causeOf(measured), io);
  } finally {
    await removeWorktree(io.cwd, before.value.root, io);
  }
}
