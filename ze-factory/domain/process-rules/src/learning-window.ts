import { visibleLines } from './findings.ts';
import { isoOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';

export interface Window {
  readonly since: string;
  readonly until: string;
  readonly threads: ReadonlySet<number>;
  readonly pending: boolean;
}
interface Started {
  readonly pendingId: number;
  readonly id: number;
  readonly until: string;
  readonly key: string;
  readonly threads: readonly number[];
  readonly report: number | undefined;
  readonly awaitingArchives: boolean;
  readonly stamps: readonly string[];
}
function marker(c: TrackerComment, revision: string, since: string) {
  const parts = c.body.split(/\r?\n/u);
  if (parts[1]?.startsWith('Parts ')) return undefined;
  const fields =
    /^LEARNING (COVERAGE|WINDOW) ([a-f0-9]{64}) (\S+) (\S+) ([a-f0-9]{64})(?: report=([1-9]\d*))?$/u.exec(
      parts[0] ?? '',
    );
  if (fields?.[2] !== revision || fields[3] !== since) return undefined;
  const until = String(fields[4]);
  if (!(Date.parse(until) > Date.parse(since) && Date.parse(until) <= Date.parse(c.createdAt)))
    return undefined;
  const threads = parts
    .filter((s) => s.startsWith('Threads '))
    .flatMap((s) => s.slice(8).split(' ').map(Number).filter(Number.isSafeInteger));
  return {
    awaitingArchives: parts.includes('Recovered orders'),
    stamps: parts
      .filter((line) => line.startsWith('Targets '))
      .flatMap((line) => line.slice(8).split(' ').filter(Boolean)),
    kind: fields[1],
    until,
    key: String(fields[5]),
    id: c.id,
    pendingId: c.id,
    threads,
    report: fields[6] === undefined ? undefined : Number(fields[6]),
  };
}
function receipt(c: TrackerComment, key: string): boolean {
  const lines = visibleLines(c.body);
  return (
    c.trusted &&
    c.body.split(/\r?\n/u)[0] === `LEARNING REPORT ${key}` &&
    lines.some((l) => /^(?:Evidence|Excluded): \S/u.test(l))
  );
}
export function reported(
  comments: readonly TrackerComment[],
  header: string,
  key: string,
): number | undefined {
  const start = comments.find((c) => c.trusted && c.body.startsWith(`${header}\n`));
  return start === undefined
    ? undefined
    : comments.find((c) => c.id > start.id && receipt(c, key))?.id;
}
function confirmed(
  notes: readonly TrackerComment[],
  begin: Started | undefined,
  end: Started,
): boolean {
  if (begin?.key !== end.key || begin.until !== end.until) return false;
  return notes.some(
    (c) => c.id === end.report && c.id > begin.id && c.id < end.id && receipt(c, end.key),
  );
}
function remember(targets: Map<number, string>, begin: Started | undefined): void {
  for (const row of begin?.stamps ?? []) {
    const n = Number(row.split('=')[0]);
    if (Number.isSafeInteger(n) && n > 0) targets.set(n, row);
  }
}
function keepDiscoveries(body: string, earliest: Map<number, number>): void {
  for (const line of body.split(/\r?\n/u)) {
    if (!line.startsWith('Discoveries ')) continue;
    for (const pair of line.slice(12).split(' ')) {
      const [n = 0, time = 0] = pair.split('=').map(Number);
      if (Number.isSafeInteger(n) && n > 0 && Number.isFinite(new Date(time).getTime()))
        earliest.set(n, Math.min(time, earliest.get(n) ?? time));
    }
  }
}
function rememberOrders(body: string, coveredOrders: Set<string>): void {
  for (const line of body.split(/\r?\n/u)) {
    if (!line.startsWith('Orders ')) continue;
    for (const key of line.slice(7).split(' '))
      if (/^[a-f0-9]{64}$/u.test(key)) coveredOrders.add(key);
  }
}
function pendingStart(
  notes: readonly TrackerComment[],
  previous: Started | undefined,
  current: Started,
  body: string,
): Started {
  if (!previous || notes.find((n) => n.id === previous.id)?.body !== body) return current;
  if (notes.some((n) => n.id > current.id && receipt(n, current.key)))
    return { ...previous, pendingId: current.id };
  return previous;
}
export function windowOf(
  comments: readonly TrackerComment[],
  revision: string,
  start: string,
  now: number,
): Window & {
  readonly pendingIds: ReadonlySet<number>;
  readonly coveredOrders: ReadonlySet<string>;
  readonly awaitingArchives: boolean;
  readonly earliest: ReadonlyMap<number, number>;
  readonly frozen: readonly string[] | undefined;
  readonly targets: ReadonlyMap<number, string>;
  readonly reports: ReadonlyMap<string, number>;
} {
  const coveredOrders = new Set<string>();
  const earliest = new Map<number, number>();
  const targets = new Map<number, string>();
  const reports = new Map<string, number>();
  let since = start;
  const pending = new Map<string, Started>();
  const threads = new Set<number>();
  for (const c of comments.filter((row) => row.trusted).toSorted((a, b) => a.id - b.id)) {
    const fields = marker(c, revision, since);
    if (!fields) continue;
    if (fields.kind === 'WINDOW') {
      keepDiscoveries(c.body, earliest);
      pending.set(fields.key, pendingStart(comments, pending.get(fields.key), fields, c.body));
      for (const n of fields.threads) threads.add(n);
    } else if (confirmed(comments, pending.get(fields.key), fields)) {
      rememberOrders(c.body, coveredOrders);
      remember(targets, pending.get(fields.key));
      if (fields.report !== undefined) reports.set(fields.key, fields.report);
      since = fields.until;

      pending.clear();
    }
  }
  return {
    since,
    threads,
    earliest,
    coveredOrders,
    pendingIds: new Set([...pending.values()].map((v) => v.pendingId)),
    targets,
    reports,
    ...pendingState(pending, now),
  };
}
function pendingState(pending: ReadonlyMap<string, Started>, now: number) {
  const latest = [...pending.values()].at(-1);
  return {
    until: latest?.until ?? isoOf(Math.floor(now / 1000) * 1000),
    awaitingArchives: latest?.awaitingArchives === true,
    frozen: latest?.stamps,
    pending: pending.size > 0,
  };
}
