import { isoOf } from './model.ts';
import type { RunRecord } from './model.ts';
import { withoutSplitGitHubTokens, withoutTokens } from './token-text.ts';

export const RUNNER_HOLD_CAUSES = Object.freeze([
  'tracker-down',
  'credentials',
  'permission',
  'git-remote-down',
  'gate-tools',
  'runner-fault',
  'core-down',
  'disk-low',
  'state-unwritable',
  'team-stop',
  'self-update',
  'base-move',
  'failed-runs',
  'environment',
] as const);
export const VENDOR_HOLD_CAUSES = Object.freeze(['provider-limited', 'harness-screen'] as const);
export const SLOT_PARK_CAUSES = Object.freeze([
  'model-failures',
  'harness-no-exit',
  'run-defect',
  'start-screen',
  'session-pushed',
  'job-passes',
  'esc-withheld',
  'blocked-dialog',
  'harness-left-out',
] as const);

export type RunnerHoldCause = (typeof RUNNER_HOLD_CAUSES)[number];
export type VendorHoldCause = (typeof VENDOR_HOLD_CAUSES)[number];
export type SlotParkCause = (typeof SLOT_PARK_CAUSES)[number];
export type HoldCause = RunnerHoldCause | VendorHoldCause | SlotParkCause;
export type HoldScope = 'runner' | `vendor:${string}` | `slot:${string}`;

export const HALF_OPEN_CAUSES: readonly HoldCause[] = Object.freeze([
  'failed-runs',
  'environment',
  'provider-limited',
  'model-failures',
  'run-defect',
  'session-pushed',
  'job-passes',
]);

export interface HoldKey {
  readonly scope: HoldScope;
  readonly cause: HoldCause;
}

export interface HoldRecord extends HoldKey {
  readonly since: string;
  readonly attempt: number;
  readonly nextProbeAt: string;
  readonly probing: boolean;
  readonly evidence: string;
  readonly escalatedAt: string | null;
}

export interface HoldPolicy {
  readonly baseMs: number;
  readonly maxMs: number;
}

export const EVIDENCE_MAX = 300;
const WAIT_FLOOR_MS = 1000;
const JITTER_SPAN = 0.2;
const JITTER_STEPS = 4001;
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function withoutControls(text: string, kept: string): string {
  return Array.from(text)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return (code >= 32 && code !== 127) || kept.includes(char);
    })
    .join('');
}

function printable(text: string): string {
  const maskedWithLinesAndColourCodes = withoutTokens(
    withoutControls(withoutSplitGitHubTokens(text, '[token]'), '\t\n\r\u001b'),
    '[token]',
  );
  return withoutTokens(withoutControls(maskedWithLinesAndColourCodes, ''), '[token]');
}

export function boundedEvidence(text: string): string {
  return printable(text).slice(0, EVIDENCE_MAX);
}

function fnv1a(text: string): number {
  let hash = FNV_OFFSET;
  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), FNV_PRIME) >>> 0;
  }
  return hash;
}

export function holdWaitMs(policy: HoldPolicy, attempt: number, scope: HoldScope): number {
  if (!Number.isFinite(attempt) || attempt < 1 || !(policy.baseMs > 0)) return WAIT_FLOOR_MS;
  const plain = Math.min(policy.baseMs * 2 ** (attempt - 1), policy.maxMs);
  const jitter = (fnv1a(`${scope}#${String(attempt)}`) % JITTER_STEPS) / (JITTER_STEPS - 1);
  const wait = Math.round(plain * (1 + (jitter * 2 - 1) * JITTER_SPAN));
  return Math.max(WAIT_FLOOR_MS, Math.min(wait, Math.round(policy.maxMs * (1 + JITTER_SPAN))));
}

export function sameHold(a: HoldKey, b: HoldKey): boolean {
  return a.scope === b.scope && a.cause === b.cause;
}

interface StartInput extends HoldKey {
  readonly evidence: string;
  readonly now: number;
  readonly policy: HoldPolicy;
  readonly notBefore?: number;
}

function probeAt(input: StartInput, attempt: number): string {
  const wait = holdWaitMs(input.policy, attempt, input.scope);
  return isoOf(Math.max(input.now + wait, input.notBefore ?? 0));
}

function newRecord(input: StartInput): HoldRecord {
  return {
    scope: input.scope,
    cause: input.cause,
    since: isoOf(input.now),
    attempt: 1,
    nextProbeAt: probeAt(input, 1),
    probing: false,
    evidence: boundedEvidence(input.evidence),
    escalatedAt: null,
  };
}

function restarted(record: HoldRecord, input: StartInput): HoldRecord {
  const evidence = boundedEvidence(input.evidence);
  if (!record.probing) return { ...record, evidence };
  const attempt = record.attempt + 1;
  return { ...record, attempt, nextProbeAt: probeAt(input, attempt), probing: false, evidence };
}

export function startedHold(
  holds: readonly HoldRecord[],
  input: HoldKey & {
    readonly evidence: string;
    readonly now: number;
    readonly policy: HoldPolicy;
    readonly notBefore?: number;
  },
): readonly HoldRecord[] {
  return holds.some((record) => sameHold(record, input))
    ? holds.map((record) => (sameHold(record, input) ? restarted(record, input) : record))
    : [...holds, newRecord(input)];
}

export function probeStarted(holds: readonly HoldRecord[], key: HoldKey): readonly HoldRecord[] {
  return holds.some((record) => sameHold(record, key))
    ? holds.map((record) => (sameHold(record, key) ? { ...record, probing: true } : record))
    : holds;
}

export function probeFailed(
  holds: readonly HoldRecord[],
  input: HoldKey & {
    readonly evidence: string;
    readonly now: number;
    readonly policy: HoldPolicy;
  },
): readonly HoldRecord[] {
  if (!holds.some((record) => sameHold(record, input))) return holds;
  return holds.map((record) => {
    if (!sameHold(record, input)) return record;
    const attempt = record.attempt + 1;
    return {
      ...record,
      attempt,
      nextProbeAt: probeAt(input, attempt),
      probing: false,
      evidence: boundedEvidence(input.evidence),
    };
  });
}

export function holdLifted(holds: readonly HoldRecord[], key: HoldKey): readonly HoldRecord[] {
  return holds.some((record) => sameHold(record, key))
    ? holds.filter((record) => !sameHold(record, key))
    : holds;
}

function isDue(record: HoldRecord, now: number, policy: HoldPolicy): boolean {
  if (record.probing) return false;
  const at = Date.parse(record.nextProbeAt);
  return Number.isNaN(at) || at <= now || at - now > policy.maxMs * (1 + JITTER_SPAN);
}

export function dueHolds(
  holds: readonly HoldRecord[],
  now: number,
  policyOf: (record: HoldRecord) => HoldPolicy,
): readonly HoldRecord[] {
  return holds.filter((record) => isDue(record, now, policyOf(record)));
}

function blocks(record: HoldRecord): boolean {
  return !(record.probing && HALF_OPEN_CAUSES.includes(record.cause));
}

function heldIn(holds: readonly HoldRecord[], scope: HoldScope): boolean {
  return holds.some((record) => record.scope === scope && blocks(record));
}

export function runnerHeld(holds: readonly HoldRecord[]): boolean {
  return heldIn(holds, 'runner');
}

export function slotParked(holds: readonly HoldRecord[], slot: string): boolean {
  return heldIn(holds, `slot:${slot}`);
}

const VENDOR_SLUG_MAX = 40;
const VENDOR_SLUG_FALLBACK = 'unknown';

export function vendorScopeOf(vendor: string): HoldScope {
  const slug = vendor
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/gu, '-')
    .replaceAll(/-{2,}/gu, '-')
    .replaceAll(/^-+|-+$/gu, '')
    .slice(0, VENDOR_SLUG_MAX);
  return `vendor:${slug === '' ? VENDOR_SLUG_FALLBACK : slug}`;
}

export function vendorHeld(holds: readonly HoldRecord[], vendor: string): boolean {
  return heldIn(holds, vendorScopeOf(vendor));
}

export function sessionErrored(run: Pick<RunRecord, 'lastWorkingAt'> | null): boolean {
  return run !== null && run.lastWorkingAt !== null;
}

export function escalationDue(record: HoldRecord, now: number, escalateMs: number): boolean {
  if (record.escalatedAt !== null) return false;
  const since = Date.parse(record.since);
  return !Number.isNaN(since) && now - since >= escalateMs;
}
