import {
  countOrNone,
  fieldsOf,
  firstLineOf,
  wordsOf,
} from '@better-effect/zf-model/internal/marker-fields.ts';
import type { MarkerReleaseReason, RunOutcome } from '@better-effect/zf-model/internal/model.ts';

export {
  endLine,
  jobLeaseLine,
  parseEndLine,
  parseJobLease,
  parseStartLine,
  startLine,
} from './marker-lines.ts';
export type {
  EndLineFields,
  JobLeaseFields,
  SlotSuffix,
  StartLineFields,
  StartSlot,
} from './marker-lines.ts';

export interface ClaimMarker {
  readonly kind: 'claim';
  readonly stage: string;
  readonly worker: string;
  readonly model?: string;
  readonly leaseUntil: string;
  readonly step?: string;
  readonly head?: string;
  readonly run?: string;
  readonly id: number;
  readonly createdAt: string;
}

export interface ReleasedMarker {
  readonly kind: 'released';
  readonly stage: string;
  readonly worker: string;
  readonly leaseUntil: string;
  readonly reason: MarkerReleaseReason;
  readonly run?: string;
  readonly id: number;
  readonly createdAt: string;
}

export interface TraceMarker {
  readonly kind: 'trace';
  readonly worker: string;
  readonly model: string;
  readonly run: string;
  readonly outcome: RunOutcome;
  readonly offPath: number;
  readonly tokens: number | 'unknown';
  readonly cost: number | 'unknown';
  readonly id: number;
  readonly createdAt: string;
}

export type ParsedMarker = ClaimMarker | ReleasedMarker | TraceMarker;
export type RefSort = 'owned' | 'expired' | 'released' | 'ambiguous';

export interface ClaimFields {
  readonly stage: string;
  readonly worker: string;
  readonly model: string;
  readonly leaseUntil: string;
  readonly step: string;
  readonly head: string | undefined;
  readonly run: string;
}

export interface ReleasedFields {
  readonly stage: string;
  readonly worker: string;
  readonly leaseUntil: string;
  readonly reason: MarkerReleaseReason;
  readonly run: string | undefined;
}

export interface TraceFields {
  readonly worker: string;
  readonly model: string;
  readonly run: string;
  readonly outcome: RunOutcome;
  readonly offPath: number;
  readonly tokens: number | 'unknown';
  readonly cost: number | 'unknown';
  readonly read: readonly string[];
  readonly extra: readonly string[];
}

export interface MarkerComment {
  readonly id: number;
  readonly createdAt: string;
  readonly body: string;
}

interface Chain {
  readonly claim: ClaimMarker | undefined;
  readonly closed: boolean;
  readonly newest: ClaimMarker | ReleasedMarker | undefined;
}

const REASONS: readonly string[] = Object.freeze([
  'done',
  'handoff',
  'waiting',
  'blocked',
  'stopped',
  'lease-expired',
]);
const OUTCOMES: readonly string[] = Object.freeze([
  'completed',
  'handed-off',
  'blocked',
  'paused',
  'failed',
  'ownership-lost',
]);
const NONE = 'none';

function isReason(text: string): text is MarkerReleaseReason {
  return REASONS.includes(text);
}

function isOutcome(text: string): text is RunOutcome {
  return OUTCOMES.includes(text);
}

function optionalOf(text: string | undefined): string | undefined {
  return text === undefined || text === NONE ? undefined : text;
}

function claimOf(
  fields: ReadonlyMap<string, string>,
  meta: { readonly id: number; readonly createdAt: string },
): ClaimMarker | undefined {
  const stage = fields.get('stage');
  const worker = fields.get('worker');
  const leaseUntil = fields.get('lease-until');
  if (stage === undefined || worker === undefined || leaseUntil === undefined) return undefined;
  const model = fields.get('model');
  const step = fields.get('step');
  const head = optionalOf(fields.get('head'));
  const run = optionalOf(fields.get('run'));
  return {
    kind: 'claim',
    stage,
    worker,
    leaseUntil,
    ...(model === undefined ? {} : { model }),
    ...(step === undefined ? {} : { step }),
    ...(head === undefined ? {} : { head }),
    ...(run === undefined ? {} : { run }),
    ...meta,
  };
}

function releasedOf(
  fields: ReadonlyMap<string, string>,
  meta: { readonly id: number; readonly createdAt: string },
): ReleasedMarker | undefined {
  const stage = fields.get('stage');
  const worker = fields.get('worker');
  const leaseUntil = fields.get('lease-until');
  const reason = fields.get('reason') ?? '';
  if (stage === undefined || worker === undefined || leaseUntil === undefined) return undefined;
  if (!isReason(reason)) return undefined;
  const run = optionalOf(fields.get('run'));
  return {
    kind: 'released',
    stage,
    worker,
    leaseUntil,
    reason,
    ...(run === undefined ? {} : { run }),
    ...meta,
  };
}

function tokensOf(text: string | undefined): number | 'unknown' | undefined {
  if (text === 'unknown') return 'unknown';
  return countOrNone(text);
}

function costOf(text: string | undefined): number | 'unknown' | undefined {
  if (text === 'unknown') return 'unknown';
  const value = Number(text);
  return text !== undefined && text !== '' && Number.isFinite(value) ? value : undefined;
}

function traceOf(
  fields: ReadonlyMap<string, string>,
  meta: { readonly id: number; readonly createdAt: string },
): TraceMarker | undefined {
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
  return { kind: 'trace', worker, model, run, outcome, offPath, tokens, cost, ...meta };
}

export function parseMarker(comment: MarkerComment): ParsedMarker | undefined {
  const words = wordsOf(firstLineOf(comment.body));
  const fields = fieldsOf(words);
  const meta = { id: comment.id, createdAt: comment.createdAt };
  switch (words[0]) {
    case 'CLAIM':
      return claimOf(fields, meta);
    case 'RELEASED':
      return releasedOf(fields, meta);
    case 'TRACE':
      return traceOf(fields, meta);
    case undefined:
    default:
      return undefined;
  }
}

function timeOf(marker: { readonly createdAt: string }): number {
  const time = Date.parse(marker.createdAt);
  return Number.isNaN(time) ? 0 : time;
}

function oldestFirst(markers: readonly ParsedMarker[]): readonly ParsedMarker[] {
  return markers.toSorted((a, b) =>
    timeOf(a) - timeOf(b) === 0 ? a.id - b.id : timeOf(a) - timeOf(b),
  );
}

function matches(claim: ClaimMarker, released: ReleasedMarker): boolean {
  if (claim.run !== undefined && released.run !== undefined) return claim.run === released.run;
  return claim.run === undefined && released.run === undefined && claim.worker === released.worker;
}

function chainOf(markers: readonly ParsedMarker[]): Chain {
  let chain: Chain = { claim: undefined, closed: false, newest: undefined };
  for (const marker of oldestFirst(markers)) {
    if (marker.kind === 'claim') {
      chain = { claim: marker, closed: false, newest: marker };
    } else if (
      marker.kind === 'released' &&
      chain.claim !== undefined &&
      matches(chain.claim, marker)
    ) {
      chain = { claim: chain.claim, closed: true, newest: marker };
    }
  }
  return chain;
}

function isLive(claim: ClaimMarker, now: number): boolean {
  return Date.parse(claim.leaseUntil) > now;
}

export function holderOf(markers: readonly ParsedMarker[], now: number): ClaimMarker | undefined {
  const { claim, closed } = chainOf(markers);
  return claim !== undefined && !closed && isLive(claim, now) ? claim : undefined;
}

export function newestOf(
  markers: readonly ParsedMarker[],
): ClaimMarker | ReleasedMarker | undefined {
  return chainOf(markers).newest;
}

function ofStage(markers: readonly ParsedMarker[], stage: string): readonly ParsedMarker[] {
  return markers.filter((marker) => marker.kind !== 'trace' && marker.stage === stage);
}

export function sortRef(state: string, markers: readonly ParsedMarker[], now: number): RefSort {
  const { claim, closed } = chainOf(ofStage(markers, state));
  if (claim === undefined) return 'ambiguous';
  if (closed) return 'released';
  const holder = holderOf(markers, now);
  if (holder?.id === claim.id) return 'owned';
  return holder === undefined && !isLive(claim, now) ? 'expired' : 'ambiguous';
}

export function claimLine(fields: ClaimFields): string {
  return `CLAIM stage=${fields.stage} worker=${fields.worker} model=${fields.model} lease-until=${fields.leaseUntil} step=${fields.step} head=${fields.head ?? NONE} run=${fields.run}`;
}

export function releasedLine(fields: ReleasedFields): string {
  return `RELEASED stage=${fields.stage} worker=${fields.worker} lease-until=${fields.leaseUntil} reason=${fields.reason} run=${fields.run ?? NONE}`;
}

export function traceText(fields: TraceFields): string {
  const head = `TRACE worker=${fields.worker} model=${fields.model} run=${fields.run} outcome=${fields.outcome} off-path=${String(fields.offPath)} tokens=${String(fields.tokens)} cost=${String(fields.cost)}`;
  return [head, `read: ${fields.read.join(' ')}`, ...fields.extra].join('\n');
}

export function stopOrderIn(body: string, prefix: string): string | undefined {
  for (const match of body.matchAll(/^STOP CONTRIBUTE(?:[ \t]+(\S+))?[ \t]*\r?$/gmu)) {
    if (match[1] === undefined || match[1] === prefix) return match[0].trim();
  }
  return undefined;
}

export function markerTextsOf(markdown: string): ReadonlyMap<string, string> {
  const texts = new Map<string, string>();
  for (const match of markdown.matchAll(/^- `([a-z0-9-]+)`: (.+)$/gmu)) {
    if (match[1] !== undefined && match[2] !== undefined && !texts.has(match[1])) {
      texts.set(match[1], match[2]);
    }
  }
  return texts;
}
