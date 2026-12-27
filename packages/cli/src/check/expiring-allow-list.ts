import { settleSync } from '@better-effect/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';

export interface AllowListEntry {
  readonly name: string;
  readonly until: string;
  readonly reason: string;
}

export interface ParsedAllowList {
  readonly entries: readonly AllowListEntry[];
  readonly errors: readonly string[];
}

export type AllowListVerdict =
  | { readonly kind: 'not-listed' }
  | { readonly kind: 'warning'; readonly entry: AllowListEntry }
  | { readonly kind: 'error'; readonly entry: AllowListEntry };

interface EntryAt {
  readonly source: string;
  readonly index: number;
}

interface Tally {
  readonly entries: AllowListEntry[];
  readonly errors: string[];
  readonly listed: Map<string, number>;
}

const DATE_SHAPE = Object.freeze(/^\d{4}-\d{2}-\d{2}$/);

const at = ({ source, index }: EntryAt): string => `${source}: entry ${String(index)}`;

function textField(entry: Readonly<Record<string, unknown>>, field: string): string | undefined {
  const value = entry[field];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function textError(
  entry: Readonly<Record<string, unknown>>,
  field: string,
  place: EntryAt,
): readonly string[] {
  if (textField(entry, field) !== undefined) return [];
  return [`${at(place)}: "${field}" must be a non-empty string`];
}

function isCalendarDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
}

function untilError(value: unknown, place: EntryAt): readonly string[] {
  if (typeof value !== 'string' || !DATE_SHAPE.test(value)) {
    const got = value === undefined ? 'nothing' : JSON.stringify(value);
    return [`${at(place)}: "until" must be a date YYYY-MM-DD, got ${got}`];
  }
  if (isCalendarDate(value)) return [];
  return [`${at(place)}: "until" is not a calendar date: ${JSON.stringify(value)}`];
}

function entryErrors(entry: Readonly<Record<string, unknown>>, place: EntryAt): readonly string[] {
  return [
    ...textError(entry, 'name', place),
    ...untilError(entry['until'], place),
    ...textError(entry, 'reason', place),
  ];
}

function addEntry(value: unknown, place: EntryAt, tally: Tally): void {
  if (!isRecord(value)) {
    tally.errors.push(`${at(place)} is not an object`);
    return;
  }
  const name = textField(value, 'name');
  const first = name === undefined ? undefined : tally.listed.get(name);
  if (name !== undefined && first !== undefined) {
    tally.errors.push(`${at(place)}: "name" ${name} is already listed in entry ${String(first)}`);
  } else if (name !== undefined) {
    tally.listed.set(name, place.index);
  }
  tally.errors.push(...entryErrors(value, place));
  tally.entries.push({
    name: name ?? '',
    until: textField(value, 'until') ?? '',
    reason: textField(value, 'reason') ?? '',
  });
}

const rejected = (errors: readonly string[]): ParsedAllowList => ({ entries: [], errors });

export function parseAllowList(text: string, source: string): ParsedAllowList {
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok') return rejected([`${source}: not valid JSON`]);
  const list = parsed.value;
  if (!isArray(list)) return rejected([`${source}: the top level must be a JSON array`]);
  const tally: Tally = { entries: [], errors: [], listed: new Map() };
  for (const [index, value] of list.entries()) addEntry(value, { source, index }, tally);
  if (tally.errors.length > 0) return rejected(tally.errors);
  return { entries: tally.entries, errors: [] };
}

function snapshotEntry(
  entries: readonly AllowListEntry[],
  index: number,
): AllowListEntry | undefined {
  const read = settleSync((): AllowListEntry | undefined => {
    const entry = entries[index];
    if (entry === undefined) return undefined;
    const { name, until, reason } = entry;
    return { name, until, reason };
  });
  return read.kind === 'ok' ? read.value : undefined;
}

function snapshotEntries(entries: readonly AllowListEntry[]): readonly AllowListEntry[] {
  const length = settleSync(() => entries.length);
  if (length.kind !== 'ok') return [];
  const found: AllowListEntry[] = [];
  for (let index = 0; index < length.value; index += 1) {
    const entry = snapshotEntry(entries, index);
    if (entry !== undefined) found.push(entry);
  }
  return found;
}

export function allowListVerdict(
  name: string,
  entries: readonly AllowListEntry[],
  today: string,
): AllowListVerdict {
  const entry = snapshotEntries(entries).find((candidate) => candidate.name === name);
  if (entry === undefined) return { kind: 'not-listed' };
  return { kind: today <= entry.until ? 'warning' : 'error', entry };
}

export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}
