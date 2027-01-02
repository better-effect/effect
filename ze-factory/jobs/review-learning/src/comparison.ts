import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  ComparisonPort,
  InitialOrder,
  JobFault,
  WordingChange,
} from '@better-effect/zf-job-contract';

interface Case {
  readonly run: string;
  readonly url: string;
  readonly incident: string;
  readonly expected: string;
}
export interface Trial extends WordingChange {
  readonly cases: readonly Case[];
}
export interface Source {
  readonly discovery?: boolean;
  readonly url: string;
  readonly source: number;
  readonly createdAt: string;
}
export interface ComparisonInput {
  readonly port: ComparisonPort;
  readonly item: Case;
  readonly edit: WordingChange;
  readonly orders: readonly InitialOrder[];
  readonly sources: readonly Source[];
  readonly mayGoOn: () => boolean;
}
export interface Comparison {
  readonly outcome: 'improved' | 'regressed' | 'tie' | 'uncertain' | 'excluded' | 'interrupted';
  readonly reason: string;
  readonly before?: string;
  readonly after?: string;
}
function caseOf(line: string): Case | undefined {
  const match = /^Case: (\S+) \| (\S+) \| ([a-z0-9-]+) \| (\S.*)$/u.exec(line);
  if (!match) return undefined;
  const [, run = '', url = '', incident = '', expected = ''] = match;
  return { run, url, incident, expected };
}
function question(line: string | undefined, prefix: string): string | undefined {
  if (!line?.startsWith(prefix)) return undefined;
  const value = line.slice(prefix.length).trim();
  if (value === '-') return '';
  return value.endsWith('?') ? value : undefined;
}
export function parseTrial(body: string, key: string): Trial | undefined {
  const [header, original, candidate, ...rows] = body.trimEnd().split(/\r?\n/u);
  if (header !== `LEARNING TRIAL ${key}`) return undefined;
  const before = question(original, 'Before: ');
  const after = question(candidate, 'After: ');
  if (before === undefined || after === undefined || before === after) return undefined;
  const cases = rows.map(caseOf).filter((c) => c !== undefined);
  if (cases.length === 0 || cases.length !== rows.length) return undefined;
  return { before, after, cases };
}
function recover({ item, orders, sources }: ComparisonInput): InitialOrder | undefined {
  const origin = sources.find((s) => s.url === item.url);
  const hits = orders.filter((o) => o.runId === item.run);
  const order = hits[0];
  if (origin?.discovery !== true || !order || hits.length !== 1 || order.fingerprint === undefined)
    return undefined;
  if (origin.source !== order.issue && origin.source !== order.pull) return undefined;
  const cutoff = firstDiscovery(order, sources);
  return order.started < cutoff ? order : undefined;
}
export function firstDiscovery(order: InitialOrder, sources: readonly Source[]): number {
  let cutoff = Number.POSITIVE_INFINITY;
  for (const s of sources) {
    if (s.discovery === true && (s.source === order.issue || s.source === order.pull))
      cutoff = Math.min(cutoff, Date.parse(s.createdAt));
  }
  return cutoff;
}
function outcomeOf(
  winner: 'first' | 'second' | 'tie' | 'uncertain',
  flip: boolean,
): Comparison['outcome'] {
  if (winner === 'tie' || winner === 'uncertain') return winner;
  return (winner === 'first') === flip ? 'improved' : 'regressed';
}
const interrupted: Comparison = Object.freeze({ outcome: 'interrupted', reason: 'Lease ended' });
export function compareCase(input: ComparisonInput): Op<Comparison, JobFault> {
  return op<{ errors: JobFault }>('compare-case')(async (ctx): Promise<Comparison> => {
    const order = recover(input);
    if (!order)
      return { outcome: 'excluded', reason: 'Missing unique original order before this finding' };
    const { port, edit, mayGoOn } = input;
    if (!mayGoOn()) return interrupted;
    const flip = port.flip();
    const changes = variants(edit, flip);
    const a = await ctx.use(port.perform({ order, edit: changes.first }));
    if (a.kind === 'excluded') return { outcome: 'excluded', reason: a.reason };
    if (!mayGoOn()) return interrupted;
    const b = await ctx.use(port.perform({ order, edit: changes.second }));
    if (b.kind === 'excluded') return { outcome: 'excluded', reason: b.reason };
    if (!mayGoOn()) return interrupted;
    if (a.environment !== b.environment || a.environment === '')
      return { outcome: 'excluded', reason: 'Different inputs, tools or model' };
    return ctx.use(judge(input, flip, a.output, b.output));
  });
}
function judge(
  { port, item }: ComparisonInput,
  flip: boolean,
  first: string,
  second: string,
): Op<Comparison, JobFault> {
  return op<{ errors: JobFault }>('blind-comparison')(async (ctx): Promise<Comparison> => {
    const result = await ctx.use(port.evaluate({ first, second, expected: item.expected }));
    if (result.kind === 'excluded') return { outcome: 'excluded', reason: result.reason };
    return {
      outcome: outcomeOf(result.winner, flip),
      reason: result.reason,
      before: flip ? result.second : result.first,
      after: flip ? result.first : result.second,
    };
  });
}
function variants(edit: WordingChange, flip: boolean) {
  return flip ? { first: edit, second: undefined } : { first: undefined, second: edit };
}
