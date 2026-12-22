import { err, op, run } from '@better-effect/kernel';
import type { Result, SyncResult } from '@better-effect/kernel';
import { readMainInputs } from './airlocks/bench-io.ts';
import { errorOf } from './supplied.ts';
import { BenchError } from './errors.ts';
import { EXIT_USAGE, IO_LIMIT, LOOP_LIMIT, MAX_RERUNS, PAIRS } from './model.ts';
import type { MainOptions, PairName, PairResult } from './model.ts';
import { measurePair } from './measure.ts';
import { exitCode, formatReport, writeReport } from './report.ts';

interface ParsedArguments {
  readonly pair: PairName | undefined;
  readonly outputPath: string | undefined;
}

const usage = 'Usage: bench-core:bench -- [--pair io|loop] [--out <path>]';

export async function main(args: readonly string[], options: MainOptions): Promise<number> {
  const result = await run(
    op('bench-core command')(async () => {
      return await execute(args, options);
    }),
  );
  return result.kind === 'ok' ? result.value : EXIT_USAGE;
}

async function execute(args: readonly string[], options: MainOptions): Promise<number> {
  const parsed = parseArguments(args);
  if (parsed.kind !== 'ok') return usageFailure(parsed);
  const loaded = readMainInputs(options, parsed.value.outputPath !== undefined);
  if (loaded.kind !== 'ok') return usageFailure(loaded);
  const measured = await measurePairs(parsed.value.pair, loaded.value.measure);
  if (measured.kind !== 'ok') return usageFailure(measured);
  console.log(formatReport(measured.value));
  return publishReport(parsed.value.outputPath, measured.value, loaded.value.files);
}

async function measurePairs(
  selected: PairName | undefined,
  measure: MainOptions['measure'],
): Promise<SyncResult<readonly PairResult[], BenchError>> {
  const pairs = selected === undefined ? PAIRS : [selected];
  const results: PairResult[] = [];
  for (const pair of pairs) {
    const limit = pair === 'io' ? IO_LIMIT : LOOP_LIMIT;
    const measured = await measurePair(pair, measure, limit, MAX_RERUNS);
    if (measured.kind !== 'ok') return measured;
    results.push(measured.value);
  }
  return { kind: 'ok', value: results };
}

async function publishReport(
  outputPath: string | undefined,
  results: readonly PairResult[],
  files: MainOptions['files'],
): Promise<number> {
  const code = exitCode(results);
  if (outputPath === undefined || files === undefined) return code;
  const written = await writeReport(outputPath, results, files);
  if (written.kind !== 'ok') return usageFailure(written);
  if (!written.value.published) {
    console.error(written.value.message);
    return EXIT_USAGE;
  }
  if (written.value.leftover !== undefined) {
    console.error(
      `wrote ${outputPath}, but could not remove ${written.value.leftover.path} (${written.value.leftover.error}); remove it by hand`,
    );
  }
  return code;
}

function usageFailure(result: Result<unknown, BenchError>): number {
  console.error(errorOf(result)?.message ?? 'Could not validate benchmark input');
  return EXIT_USAGE;
}

function parseArguments(args: readonly string[]): SyncResult<ParsedArguments, BenchError> {
  let pair: PairName | undefined;
  let outputPath: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? '';
    if (argument === '--pair') {
      const parsed = parsePair(args, index, pair);
      if (parsed.kind !== 'ok') return parsed;
      pair = parsed.value.pair;
      index = parsed.value.nextIndex;
    } else if (argument === '--out') {
      const parsed = parseOutputPath(args, index, outputPath);
      if (parsed.kind !== 'ok') return parsed;
      outputPath = parsed.value.outputPath;
      index = parsed.value.nextIndex;
    } else {
      return err(usageError(argument));
    }
  }
  return { kind: 'ok', value: { pair, outputPath } };
}

function parsePair(
  args: readonly string[],
  index: number,
  prior: PairName | undefined,
): SyncResult<{ readonly pair: PairName; readonly nextIndex: number }, BenchError> {
  const value = args[index + 1];
  if (prior !== undefined || (value !== 'io' && value !== 'loop'))
    return err(usageError(value ?? '--pair'));
  return { kind: 'ok', value: { pair: value, nextIndex: index + 1 } };
}

function parseOutputPath(
  args: readonly string[],
  index: number,
  prior: string | undefined,
): SyncResult<{ readonly outputPath: string; readonly nextIndex: number }, BenchError> {
  const value = args[index + 1];
  if (prior !== undefined || value === undefined || value.startsWith('--'))
    return err(usageError('--out'));
  return { kind: 'ok', value: { outputPath: value, nextIndex: index + 1 } };
}

function usageError(argument: string): BenchError {
  return new BenchError({ message: `${usage}\nInvalid argument: ${argument}` });
}
