import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { BENCH_ROUNDS } from './bench/project-benches.ts';

type Harness = Readonly<Record<string, unknown>> | undefined;

const NOT_MEASURED = 'not measured';

function listOf(benches: unknown, key: string): readonly unknown[] {
  return propertyOf(benches, key, isArray) ?? [];
}

function timeText(median: number): string {
  return median >= 1 ? median.toFixed(3) : median.toPrecision(4);
}

function sideText(name: string, task: unknown): string {
  const measured = propertyOf(task, 'series', isRecord);
  const median = propertyOf(measured, 'median', isNumber);
  const cv = propertyOf(measured, 'cv', isNumber);
  if (median === undefined || cv === undefined) return `${name} ${NOT_MEASURED}`;
  const noisy = propertyOf(measured, 'noisy', isBoolean) === true ? ', noisy' : '';
  return `${name} ${timeText(median)} ms (cv ${(cv * 100).toFixed(1)}%${noisy})`;
}

function comparisonLine(comparison: unknown): string {
  const id = propertyOf(comparison, 'id', isString) ?? 'unnamed task';
  const before = sideText('before', propertyOf(comparison, 'before', isRecord));
  const after = sideText('after', propertyOf(comparison, 'after', isRecord));
  const ratio = propertyOf(comparison, 'ratio', isNumber);
  const compared = ratio === undefined ? '' : `, ratio ${ratio.toFixed(2)}`;
  return `- ${id}: ${before}, ${after}${compared}`;
}

function failureLine(failure: unknown): string {
  const path = propertyOf(failure, 'path', isString) ?? 'unnamed file';
  const side = propertyOf(failure, 'side', isString);
  const reason = propertyOf(failure, 'reason', isString);
  const place = side === undefined ? path : `${path} ${side}`;
  const why = reason === undefined ? '' : `: ${reason}`;
  return `- ${place}: ${NOT_MEASURED}${why}`;
}

export function projectBenchLines(harness: Harness): readonly string[] {
  const benches = propertyOf(harness, 'benches', isRecord);
  if (benches === undefined) return [];
  return [
    '## Project benches',
    '',
    `Each time is the median of ${String(BENCH_ROUNDS)} rounds. The exit code does not change.`,
    '',
    ...listOf(benches, 'comparisons').map(comparisonLine),
    ...listOf(benches, 'failures').map(failureLine),
    '',
  ];
}

export function projectBenchSummary(harness: Harness): string | undefined {
  const benches = propertyOf(harness, 'benches', isRecord);
  if (benches === undefined) return undefined;
  const compared = listOf(benches, 'comparisons').filter(
    (comparison) => propertyOf(comparison, 'ratio', isNumber) !== undefined,
  );
  const failures = listOf(benches, 'failures');
  return `benches: ${String(compared.length)} compared, ${String(failures.length)} ${NOT_MEASURED}`;
}
