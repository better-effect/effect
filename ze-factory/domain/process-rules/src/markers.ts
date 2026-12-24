import { fieldsOf, firstLineOf, wordsOf } from '@better-effect/zf-model';
import type { MarkerReleaseReason } from '@better-effect/zf-model';
import { traceOf } from './trace-marker.ts';
import type { TraceMarker } from './trace-marker.ts';

export { traceText } from './trace-marker.ts';
export type { TraceFields, TraceMarker } from './trace-marker.ts';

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
  readonly editedAt: string;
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

export interface MarkerComment {
  readonly id: number;
  readonly createdAt: string;
  readonly updatedAt?: string;
  readonly body: string;
  readonly trusted: boolean;
}

export const LEASE_CAP_FACTOR = 2;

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
const NONE = 'none';

function isReason(text: string): text is MarkerReleaseReason {
  return REASONS.includes(text);
}

function optionalOf(text: string | undefined): string | undefined {
  return text === undefined || text === NONE ? undefined : text;
}

interface Meta {
  readonly id: number;
  readonly createdAt: string;
  readonly editedAt: string;
}

function claimOf(fields: ReadonlyMap<string, string>, meta: Meta): ClaimMarker | undefined {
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

function editedAtOf(comment: MarkerComment): string {
  const edited = comment.updatedAt;
  return edited === undefined || Number.isNaN(Date.parse(edited)) ? comment.createdAt : edited;
}

export function parseMarker(comment: MarkerComment): ParsedMarker | undefined {
  if (!comment.trusted) return undefined;
  const words = wordsOf(firstLineOf(comment.body));
  const fields = fieldsOf(words);
  const meta = { id: comment.id, createdAt: comment.createdAt };
  switch (words[0]) {
    case 'CLAIM':
      return claimOf(fields, { ...meta, editedAt: editedAtOf(comment) });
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

export function liveUntilOf(claim: ClaimMarker, leaseMs: number): number {
  return Math.min(
    Date.parse(claim.leaseUntil),
    Date.parse(claim.editedAt) + LEASE_CAP_FACTOR * leaseMs,
  );
}

function isLive(claim: ClaimMarker, now: number, leaseMs: number): boolean {
  return liveUntilOf(claim, leaseMs) > now;
}

export function holderOf(
  markers: readonly ParsedMarker[],
  now: number,
  leaseMs: number,
): ClaimMarker | undefined {
  const { claim, closed } = chainOf(markers);
  return claim !== undefined && !closed && isLive(claim, now, leaseMs) ? claim : undefined;
}

export function newestOf(
  markers: readonly ParsedMarker[],
): ClaimMarker | ReleasedMarker | undefined {
  return chainOf(markers).newest;
}

function ofStage(markers: readonly ParsedMarker[], stage: string): readonly ParsedMarker[] {
  return markers.filter((marker) => marker.kind !== 'trace' && marker.stage === stage);
}

function isSuperseded(claim: ClaimMarker, markers: readonly ParsedMarker[]): boolean {
  const overall = chainOf(markers).claim;
  return overall !== undefined && overall.id !== claim.id;
}

export function sortRef(
  state: string,
  markers: readonly ParsedMarker[],
  now: number,
  leaseMs: number,
): RefSort {
  const { claim, closed } = chainOf(ofStage(markers, state));
  if (claim === undefined) return 'ambiguous';
  if (closed) return 'released';
  const holder = holderOf(markers, now, leaseMs);
  if (holder?.id === claim.id) return 'owned';
  if (holder !== undefined || isLive(claim, now, leaseMs)) return 'ambiguous';
  return isSuperseded(claim, markers) ? 'released' : 'expired';
}

function pausedStep(marker: ParsedMarker, agentID: string): 'count' | 'skip' | 'stop' {
  if (marker.kind === 'released') return 'stop';
  if (marker.kind === 'claim') return marker.worker === agentID ? 'skip' : 'stop';
  if (marker.worker !== agentID) return 'stop';
  return marker.outcome === 'paused' ? 'count' : 'stop';
}

export function pausedRoundsOf(markers: readonly ParsedMarker[], agentID: string): number {
  let rounds = 0;
  for (const marker of markers.toReversed()) {
    const step = pausedStep(marker, agentID);
    if (step === 'stop') break;
    if (step === 'count') rounds += 1;
  }
  return rounds;
}

export function claimLine(fields: ClaimFields): string {
  return `CLAIM stage=${fields.stage} worker=${fields.worker} model=${fields.model} lease-until=${fields.leaseUntil} step=${fields.step} head=${fields.head ?? NONE} run=${fields.run}`;
}

export function releasedLine(fields: ReleasedFields): string {
  return `RELEASED stage=${fields.stage} worker=${fields.worker} lease-until=${fields.leaseUntil} reason=${fields.reason} run=${fields.run ?? NONE}`;
}

function stopOrderIn(body: string, prefix: string): string | undefined {
  for (const match of body.matchAll(/^STOP CONTRIBUTE(?:[ \t]+(\S+))?[ \t]*\r?$/gmu)) {
    if (match[1] === undefined || match[1] === prefix) return match[0].trim();
  }
  return undefined;
}

export function stopOrderOf(
  comments: readonly { readonly body: string; readonly trusted: boolean }[],
  prefix: string,
): string | undefined {
  for (const comment of comments) {
    if (!comment.trusted) continue;
    const order = stopOrderIn(comment.body, prefix);
    if (order !== undefined) return order;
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
