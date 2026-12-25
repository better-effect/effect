import { costText, countOrNone } from '@better-effect/zf-model';
import type { RunOutcome, StepSpan, Usage, UsageWord } from '@better-effect/zf-model';
import { passesLine, recordText, runPartOf, stepsLine } from './trace-record.ts';
import type { PassesTotals, TraceRecord, TraceRunPart } from './trace-record.ts';

export interface TraceMarker extends TraceRunPart {
  readonly kind: 'trace';
  readonly worker: string;
  readonly model: string;
  readonly run: string;
  readonly outcome: RunOutcome;
  readonly offPath: number;
  readonly tokens: number | 'unknown';
  readonly tokensIn?: number | 'unknown';
  readonly tokensCached?: number | 'unknown';
  readonly tokensOut?: number | 'unknown';
  readonly cost: number | 'unknown' | 'unpriced';
  readonly price?: string;
  readonly usage?: UsageWord;
  readonly id: number;
  readonly createdAt: string;
}

export interface TraceFields {
  readonly worker: string;
  readonly model: string;
  readonly run: string;
  readonly outcome: RunOutcome;
  readonly offPath: number;
  readonly usage: Usage;
  readonly record: TraceRecord;
  readonly steps: readonly StepSpan[];
  readonly passes?: PassesTotals | undefined;
  readonly read: readonly string[];
  readonly extra: readonly string[];
}

interface Meta {
  readonly id: number;
  readonly createdAt: string;
}

const OUTCOMES: readonly string[] = Object.freeze([
  'completed',
  'handed-off',
  'blocked',
  'paused',
  'failed',
  'ownership-lost',
  'stopped',
]);
const USAGE_WORDS: readonly string[] = Object.freeze([
  'reported',
  'no-session',
  'no-telemetry',
  'no-slot',
  'harness-reports-none',
]);
const UNKNOWN = 'unknown';
const UNPRICED = 'unpriced';

function isOutcome(text: string): text is RunOutcome {
  return OUTCOMES.includes(text);
}

function isUsageWord(text: string | undefined): text is UsageWord {
  return text !== undefined && USAGE_WORDS.includes(text);
}

function tokensOf(text: string | undefined): number | 'unknown' | undefined {
  return text === UNKNOWN ? UNKNOWN : countOrNone(text);
}

function costOf(text: string | undefined): number | 'unknown' | 'unpriced' | undefined {
  if (text === UNKNOWN || text === UNPRICED) return text;
  const value = Number(text);
  return text !== undefined && text !== '' && Number.isFinite(value) ? value : undefined;
}

function usagePartOf(fields: ReadonlyMap<string, string>): Partial<TraceMarker> {
  const tokensIn = tokensOf(fields.get('tokens-in'));
  const tokensCached = tokensOf(fields.get('tokens-cached'));
  const tokensOut = tokensOf(fields.get('tokens-out'));
  const price = fields.get('price');
  const usage = fields.get('usage');
  return {
    ...(tokensIn === undefined ? {} : { tokensIn }),
    ...(tokensCached === undefined ? {} : { tokensCached }),
    ...(tokensOut === undefined ? {} : { tokensOut }),
    ...(price === undefined || price === '' ? {} : { price }),
    ...(isUsageWord(usage) ? { usage } : {}),
  };
}

export function traceOf(fields: ReadonlyMap<string, string>, meta: Meta): TraceMarker | undefined {
  const worker = fields.get('worker');
  const model = fields.get('model');
  const run = fields.get('run');
  const outcome = fields.get('outcome') ?? '';
  const offPath = countOrNone(fields.get('off-path'));
  const tokens = tokensOf(fields.get('tokens'));
  const cost = costOf(fields.get('cost'));
  if (
    worker === undefined ||
    model === undefined ||
    run === undefined ||
    !isOutcome(outcome) ||
    offPath === undefined ||
    tokens === undefined ||
    cost === undefined
  ) {
    return undefined;
  }
  return {
    kind: 'trace',
    worker,
    model,
    run,
    outcome,
    offPath,
    tokens,
    ...usagePartOf(fields),
    ...runPartOf(fields),
    cost,
    ...meta,
  };
}

function headOf(fields: TraceFields): string {
  const { usage } = fields;
  return `TRACE worker=${fields.worker} model=${fields.model} run=${fields.run} outcome=${fields.outcome} off-path=${String(fields.offPath)} tokens=${String(usage.tokens)} tokens-in=${String(usage.tokensIn)} tokens-cached=${String(usage.tokensCached)} tokens-out=${String(usage.tokensOut)} cost=${costText(usage.cost)} price=${usage.price} usage=${usage.usage} ${recordText(fields.record)}`;
}

function unpricedLine(usage: Usage): readonly string[] {
  return usage.unpriced.length === 0
    ? []
    : [`unpriced: ${usage.unpriced.map((use) => `${use.model}:${String(use.tokens)}`).join(',')}`];
}

export function traceText(fields: TraceFields): string {
  return [
    headOf(fields),
    `read: ${fields.read.join(' ')}`,
    stepsLine(fields.steps),
    ...(fields.passes === undefined ? [] : [passesLine(fields.passes)]),
    ...unpricedLine(fields.usage),
    ...fields.extra,
  ].join('\n');
}
