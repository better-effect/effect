import { isArray, isRecord } from '@better-effect/kernel/guards';

interface BenchmarkMiss {
  readonly gate: string;
  readonly before: number;
  readonly after: number;
  readonly limit: number;
  readonly entry: string | undefined;
  readonly measure: string | undefined;
}

function textField(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function readMiss(value: unknown): BenchmarkMiss | undefined {
  if (!isRecord(value)) return undefined;
  const gate = textField(value['gate']);
  const before = numberField(value['before']);
  const after = numberField(value['after']);
  const limit = numberField(value['limit']);
  if (gate === undefined || before === undefined || after === undefined || limit === undefined) {
    return undefined;
  }
  return {
    gate,
    before,
    after,
    limit,
    entry: textField(value['entry']),
    measure: textField(value['measure']),
  };
}

function missLine(miss: BenchmarkMiss): string {
  const entry = miss.entry === undefined ? '' : ` ${miss.entry}`;
  const measure = miss.measure === undefined ? '' : ` ${miss.measure}`;
  const before = String(miss.before);
  const after = String(miss.after);
  const limit = String(miss.limit);
  return `- ${miss.gate}${entry}${measure}: before ${before}, after ${after}, limit ${limit}`;
}

export function benchmarkLines(
  harness: Readonly<Record<string, unknown>> | undefined,
): readonly string[] {
  if (harness === undefined) return [];
  const entryError = textField(harness['entryError']);
  if (entryError !== undefined) return ['## Benchmark', '', entryError, ''];
  const raw = harness['gateMisses'];
  if (!isArray(raw)) return [];
  const misses: BenchmarkMiss[] = [];
  for (const item of raw) {
    const miss = readMiss(item);
    if (miss !== undefined) misses.push(miss);
  }
  if (misses.length === 0) return [];
  const noun = misses.length === 1 ? 'limit' : 'limits';
  return [
    '## Benchmark',
    '',
    `${String(misses.length)} regression ${noun} missed. The exit code does not change.`,
    '',
    ...misses.map(missLine),
    '',
  ];
}
