import { columnsText } from '@better-effect/tools-otel-report';
import type { UsageEvent } from '@better-effect/tools-otel-report';
import { jobSlotPart, PREFIX_PATTERN } from '@better-effect/zf-model';
import { JOB_NAMES } from '@better-effect/zf-registry';
import { usageCost } from '@better-effect/zf-pricing';
import type {
  ClaimMarker,
  ClaimWindow,
  CostInput,
  CostRow,
  CostRowKind,
  CostTotal,
  CostView,
} from './cost-model.ts';

export function teamSlotPattern(names: readonly string[]): Readonly<RegExp> {
  const slots = [...names.map(jobSlotPart), 'desk'];
  const nonWorkerNames = [...new Set([...names, ...slots])].filter((name) => {
    const dash = name.indexOf('-');
    if (dash < 0 || !PREFIX_PATTERN.test(name.slice(0, dash))) return true;
    const suffix = name.slice(dash + 1);
    return jobSlotPart(suffix) === suffix;
  });
  return Object.freeze(
    new RegExp(`^(?:[a-z0-9]+-(?:${slots.join('|')})|${nonWorkerNames.join('|')})$`, 'u'),
  );
}
export const TEAM_SLOT: Readonly<RegExp> = Object.freeze(teamSlotPattern(JOB_NAMES));
export const MARKER_FIELD = '(?<key>[\\w-]+)=(?<value>\\S+)';
export const COST_DIGITS = 2;
export const NO_PRICE = 'no-price';
export const TEAM_LABEL = 'team';
export const NOT_LINKED_LABEL = 'not linked';

interface ParsedMarker {
  readonly marker: ClaimMarker;
  readonly fields: ReadonlyMap<string, string>;
}

function fieldsOf(line: string): ReadonlyMap<string, string> {
  return new Map(
    [...line.matchAll(new RegExp(MARKER_FIELD, 'gu'))].map((found) => [
      found.groups?.['key'] ?? '',
      found.groups?.['value'] ?? '',
    ]),
  );
}

function parsed(markers: readonly ClaimMarker[], prefix: string): readonly ParsedMarker[] {
  return markers
    .filter((marker) => marker.line.startsWith(prefix))
    .map((marker) => ({ marker, fields: fieldsOf(marker.line) }));
}

function isReleaseOf(claim: ParsedMarker, release: ParsedMarker): boolean {
  const run = claim.fields.get('run');
  const released = release.fields.get('run');
  return (
    release.marker.issue === claim.marker.issue &&
    release.marker.createdAt >= claim.marker.createdAt &&
    release.fields.get('worker') === claim.fields.get('worker') &&
    (run === undefined || released === undefined || run === released)
  );
}

function windowEnd(claim: ParsedMarker, releases: readonly ParsedMarker[], now: number): number {
  const release = releases
    .filter((candidate) => isReleaseOf(claim, candidate))
    .toSorted((first, second) => first.marker.createdAt - second.marker.createdAt)[0];
  if (release !== undefined) return release.marker.createdAt;
  const lease = Date.parse(claim.fields.get('lease-until') ?? '');
  return Number.isNaN(lease) ? Math.min(now, claim.marker.updatedAt) : Math.min(now, lease);
}

export function claimWindowsOf(
  markers: readonly ClaimMarker[],
  now: number,
): readonly ClaimWindow[] {
  const releases = parsed(markers, 'RELEASED ');
  return parsed(markers, 'CLAIM ').map((claim) => ({
    issue: claim.marker.issue,
    stage: claim.fields.get('stage') ?? '',
    worker: claim.fields.get('worker') ?? '',
    from: claim.marker.createdAt,
    to: Math.max(claim.marker.createdAt, windowEnd(claim, releases, now)),
  }));
}

interface Bucket {
  readonly kind: CostRowKind;
  readonly issue: number | undefined;
  readonly sessions: Set<string>;
  readonly harnesses: Map<string, Set<string>>;
  readonly noPrice: Set<string>;
  tokensIn: number;
  tokensCached: number;
  tokensOut: number;
  cost: number;
}

function bucketOf(kind: CostRowKind, issue: number | undefined): Bucket {
  return {
    kind,
    issue,
    sessions: new Set(),
    harnesses: new Map(),
    noPrice: new Set(),
    tokensIn: 0,
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
  };
}

function windowOf(
  windows: readonly ClaimWindow[],
  slot: string,
  time: number,
): ClaimWindow | undefined {
  return windows
    .filter((window) => window.worker === slot && window.from <= time && time <= window.to)
    .toSorted((first, second) => second.from - first.from)[0];
}

type CountedUsage = Omit<UsageEvent, 'cost'>;

function countedOf(event: UsageEvent): CountedUsage {
  const { harness, sessionID, time, model, tokensIn, tokensCached, tokensOut } = event;
  const { tokensCacheWrite, requests } = event;
  return {
    harness,
    sessionID,
    time,
    model,
    tokensIn,
    tokensCacheWrite,
    tokensCached,
    tokensOut,
    requests,
  };
}

function hasTokens(usage: CountedUsage): boolean {
  return [usage.tokensIn, usage.tokensCached, usage.tokensOut].some((count) => count > 0);
}

function keyOf(input: CostInput, usage: CountedUsage): readonly [string, CostRowKind, number?] {
  const slot = input.slots.get(usage.sessionID);
  if (slot !== undefined && TEAM_SLOT.test(slot)) return [TEAM_LABEL, 'team'];
  const window = slot === undefined ? undefined : windowOf(input.windows, slot, usage.time);
  if (window === undefined) return [NOT_LINKED_LABEL, 'not-linked'];
  return [`#${String(window.issue)}`, 'issue', window.issue];
}

function addUsage(bucket: Bucket, input: CostInput, usage: CountedUsage): void {
  const cost = usageCost(input.prices, usage);
  bucket.sessions.add(usage.sessionID);
  const sessions = bucket.harnesses.get(usage.harness) ?? new Set<string>();
  sessions.add(usage.sessionID);
  bucket.harnesses.set(usage.harness, sessions);
  bucket.tokensIn += usage.tokensIn;
  bucket.tokensCached += usage.tokensCached;
  bucket.tokensOut += usage.tokensOut;
  if (cost === undefined) bucket.noPrice.add(usage.model);
  else bucket.cost += cost;
}

function rowOfBucket(label: string, bucket: Bucket, input: CostInput): CostRow {
  return {
    kind: bucket.kind,
    label,
    issue: bucket.issue,
    pullRequest: bucket.issue === undefined ? undefined : input.pulls.get(bucket.issue),
    sessions: bucket.sessions.size,
    harnesses: Object.fromEntries(
      [...bucket.harnesses]
        .toSorted(([first], [second]) => first.localeCompare(second))
        .map(([harness, sessions]) => [harness, sessions.size]),
    ),
    tokensIn: bucket.tokensIn,
    tokensCached: bucket.tokensCached,
    tokensOut: bucket.tokensOut,
    cost: bucket.cost,
    noPrice: [...bucket.noPrice].toSorted(),
  };
}

const KIND_ORDER: Readonly<Record<CostRowKind, number>> = Object.freeze({
  issue: 0,
  team: 1,
  'not-linked': 2,
});

function compareRows(first: CostRow, second: CostRow): number {
  const kinds = KIND_ORDER[first.kind] - KIND_ORDER[second.kind];
  return kinds === 0 ? (first.issue ?? 0) - (second.issue ?? 0) : kinds;
}

function sortedRows(rows: readonly CostRow[]): readonly CostRow[] {
  return rows.toSorted((first, second) => compareRows(first, second));
}

function totalOf(rows: readonly CostRow[]): CostTotal {
  return {
    tokensIn: rows.reduce((sum, row) => sum + row.tokensIn, 0),
    tokensCached: rows.reduce((sum, row) => sum + row.tokensCached, 0),
    tokensOut: rows.reduce((sum, row) => sum + row.tokensOut, 0),
    cost: rows.reduce((sum, row) => sum + row.cost, 0),
    noPrice: [...new Set(rows.flatMap((row) => row.noPrice))].toSorted(),
  };
}

export function costView(input: CostInput): CostView {
  const buckets = new Map<string, Bucket>();
  const heard = new Set<string>();
  for (const event of input.usage) {
    const usage = countedOf(event);
    const [label, kind, issue] = keyOf(input, usage);
    const bucket = buckets.get(label) ?? bucketOf(kind, issue);
    buckets.set(label, bucket);
    addUsage(bucket, input, usage);
    if (hasTokens(usage)) heard.add(usage.harness);
  }
  const rows = sortedRows([...buckets].map(([label, bucket]) => rowOfBucket(label, bucket, input)));
  const noTokens = input.harnesses.filter((harness) => !heard.has(harness));
  return { rows, total: totalOf(rows), noTokens };
}

function harnessText(row: CostRow): string {
  return Object.entries(row.harnesses)
    .map(([harness, sessions]) => `${harness} ${String(sessions)}`)
    .join(', ');
}

function costCell(cost: number, noPrice: readonly string[]): string {
  if (noPrice.length === 0) return cost.toFixed(COST_DIGITS);
  const missing = `${NO_PRICE} ${noPrice.join(', ')}`;
  return cost > 0 ? `${cost.toFixed(COST_DIGITS)} + ${missing}` : missing;
}

function cellsOf(row: CostRow): readonly string[] {
  return [
    row.label,
    row.pullRequest === undefined ? '-' : `#${String(row.pullRequest)}`,
    String(row.sessions),
    harnessText(row),
    String(row.tokensIn),
    String(row.tokensCached),
    String(row.tokensOut),
    costCell(row.cost, row.noPrice),
  ];
}

const HEADER: readonly string[] = Object.freeze([
  'issue',
  'pr',
  'sessions',
  'harness',
  'input',
  'cached',
  'output',
  'cost',
]);

export function costText(view: CostView): string {
  const total: readonly string[] = [
    'total',
    '',
    '',
    '',
    String(view.total.tokensIn),
    String(view.total.tokensCached),
    String(view.total.tokensOut),
    costCell(view.total.cost, view.total.noPrice),
  ];
  return [
    columnsText([HEADER, ...view.rows.map((row) => cellsOf(row)), total]),
    'cost: USD at the API list price, to compare PRs and models; not the spend of a subscription',
    ...(view.total.noPrice.length === 0
      ? []
      : [
          `${NO_PRICE}: ${view.total.noPrice.join(', ')} (the tokens are counted, the cost is not)`,
        ]),
    ...(view.noTokens.length === 0
      ? []
      : [`no tokens: ${view.noTokens.join(', ')} (the total is not complete)`]),
  ].join('\n');
}
