import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { columnsText } from '@better-effect/tools-otel-report';
import type { UsageEvent } from '@better-effect/tools-otel-report';
import type {
  ClaimMarker,
  ClaimWindow,
  CostInput,
  CostRow,
  CostRowKind,
  CostTotal,
  CostView,
  LongContextRates,
  PriceRates,
  PriceRow,
  PriceTable,
} from './cost-model.ts';

export const TOKENS_PER_PRICE = 1_000_000;
export const HARNESSES: readonly string[] = Object.freeze(['claude', 'codex', 'opencode', 'grok']);
export const TEAM_SLOT = Object.freeze(/^(?:[a-z0-9]+-)?(?:sweep|watch|polish|heal|desk)$/u);
export const CONTEXT_MARK = Object.freeze(/\[[^\]]*\]$/u);
export const DATE_MARK = Object.freeze(/-\d{8}$/u);
export const MARKER_FIELD = '(?<key>[\\w-]+)=(?<value>\\S+)';
export const COST_DIGITS = 2;
export const NO_PRICE = 'no-price';
export const TEAM_LABEL = 'team';
export const NOT_LINKED_LABEL = 'not linked';

function rateOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function ratesOf(row: UnknownRecord): PriceRates | undefined {
  const input = rateOf(row['input']);
  const cachedInput = rateOf(row['cachedInput']);
  const output = rateOf(row['output']);
  if (input === undefined || cachedInput === undefined || output === undefined) return undefined;
  return { input, cachedInput, output };
}

function longContextOf(value: unknown): LongContextRates | undefined {
  if (!isRecord(value)) return undefined;
  const rates = ratesOf(value);
  const above = rateOf(value['above']);
  return rates === undefined || above === undefined ? undefined : { ...rates, above };
}

function rowOf(value: unknown): PriceRow | undefined {
  if (!isRecord(value)) return undefined;
  const rates = ratesOf(value);
  if (rates === undefined) return undefined;
  if (value['longContext'] === undefined) return rates;
  const longContext = longContextOf(value['longContext']);
  return longContext === undefined ? undefined : { ...rates, longContext };
}

export function parsePrices(value: unknown): PriceTable | undefined {
  if (!isRecord(value) || !isRecord(value['models'])) return undefined;
  const models: Record<string, PriceRow> = {};
  for (const [model, entry] of Object.entries(value['models'])) {
    const row = rowOf(entry);
    if (row === undefined) return undefined;
    models[model] = row;
  }
  return { models: Object.freeze(models) };
}

export function priceOf(table: PriceTable, model: string): PriceRow | undefined {
  const plain = model.replace(CONTEXT_MARK, '').replace(DATE_MARK, '');
  const name = Object.hasOwn(table.models, model) ? model : plain;
  return Object.hasOwn(table.models, name) ? table.models[name] : undefined;
}

function ratesFor(price: PriceRow, prompt: number): PriceRates {
  const long = price.longContext;
  return long !== undefined && prompt > long.above ? long : price;
}

export function usageCost(table: PriceTable, usage: UsageEvent): number | undefined {
  if (usage.cost > 0) return usage.cost;
  const tokens = usage.tokensIn + usage.tokensCached + usage.tokensOut;
  if (tokens === 0) return 0;
  const price = priceOf(table, usage.model);
  if (price === undefined) return undefined;
  const rates = ratesFor(price, usage.tokensIn + usage.tokensCached);
  return (
    (usage.tokensIn * rates.input +
      usage.tokensCached * rates.cachedInput +
      usage.tokensOut * rates.output) /
    TOKENS_PER_PRICE
  );
}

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

function keyOf(input: CostInput, usage: UsageEvent): readonly [string, CostRowKind, number?] {
  const slot = input.slots.get(usage.sessionID);
  if (slot !== undefined && TEAM_SLOT.test(slot)) return [TEAM_LABEL, 'team'];
  const window = slot === undefined ? undefined : windowOf(input.windows, slot, usage.time);
  if (window === undefined) return [NOT_LINKED_LABEL, 'not-linked'];
  return [`#${String(window.issue)}`, 'issue', window.issue];
}

function addUsage(bucket: Bucket, input: CostInput, usage: UsageEvent): void {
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

function silentHarnesses(usage: readonly UsageEvent[]): readonly string[] {
  return HARNESSES.filter(
    (harness) =>
      !usage.some(
        (event) =>
          event.harness === harness &&
          event.tokensIn + event.tokensCached + event.tokensOut + event.cost > 0,
      ),
  );
}

export function costView(input: CostInput): CostView {
  const buckets = new Map<string, Bucket>();
  for (const usage of input.usage) {
    const [label, kind, issue] = keyOf(input, usage);
    const bucket = buckets.get(label) ?? bucketOf(kind, issue);
    buckets.set(label, bucket);
    addUsage(bucket, input, usage);
  }
  const rows = sortedRows([...buckets].map(([label, bucket]) => rowOfBucket(label, bucket, input)));
  return { rows, total: totalOf(rows), noTokens: silentHarnesses(input.usage) };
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
