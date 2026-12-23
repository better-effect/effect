import { isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';

export interface RepoEvent {
  readonly id: number;
  readonly event: string;
  readonly label: string | undefined;
  readonly number: number;
  readonly title: string;
  readonly pull: boolean;
}

export interface StatusText {
  readonly text: string;
  readonly after: number | undefined;
}

export type Roster = Readonly<Record<string, string>>;

export interface RosterRow {
  readonly name: string;
  readonly kind: string | undefined;
  readonly ended: boolean;
}

const STATE_EVENTS: readonly string[] = Object.freeze(['closed', 'reopened', 'merged']);
const LABEL_SIGNS: Readonly<Record<string, string>> = Object.freeze({
  labeled: '+',
  unlabeled: '−',
});
const LABEL_PREFIXES: readonly string[] = Object.freeze(['stage:', 'wait:', 'decided-by:']);
const TITLE_MAX = 90;
const WEB_HOST = 'https://github.com';

export function eventsOf(values: readonly unknown[]): readonly RepoEvent[] {
  return values.flatMap((value) => {
    const id = propertyOf(value, 'id', isNumber);
    const event = propertyOf(value, 'event', isString);
    const issue = propertyOf(value, 'issue', isRecord);
    const number = propertyOf(issue, 'number', isNumber);
    if (id === undefined || event === undefined || number === undefined) return [];
    return [
      {
        id,
        event,
        label: propertyOf(propertyOf(value, 'label', isRecord), 'name', isString),
        number,
        title: propertyOf(issue, 'title', isString) ?? '',
        pull: propertyOf(issue, 'pull_request', isRecord) !== undefined,
      },
    ];
  });
}

function changeOf(event: RepoEvent): string | undefined {
  if (STATE_EVENTS.includes(event.event)) return event.event;
  const sign = LABEL_SIGNS[event.event];
  const label = event.label ?? '';
  if (sign === undefined || !LABEL_PREFIXES.some((prefix) => label.startsWith(prefix))) {
    return undefined;
  }
  return `${sign}${label}`;
}

function statusLine(events: readonly RepoEvent[], repository: string): readonly string[] {
  const first = events[0];
  const changes = events.flatMap((event) => changeOf(event) ?? []);
  if (first === undefined || changes.length === 0) return [];
  const title =
    first.title.length > TITLE_MAX ? `${first.title.slice(0, TITLE_MAX)}…` : first.title;
  const kind = first.pull ? 'PR' : 'issue';
  const link = `${WEB_HOST}/${repository}/issues/${String(first.number)}`;
  return [`${kind} #${String(first.number)} ${changes.join(' ')} · ${title}\n${link}`];
}

export function statusText(
  events: readonly RepoEvent[],
  after: number | undefined,
  repository: string,
): StatusText {
  const newest = Math.max(after ?? 0, ...events.map((event) => event.id));
  if (after === undefined) return { text: '', after: events.length === 0 ? undefined : newest };
  const fresh = events
    .filter((event) => event.id > after)
    .toSorted((left, right) => left.id - right.id);
  const numbers = [...new Set(fresh.map((event) => event.number))];
  const lines = numbers.flatMap((number) =>
    statusLine(
      fresh.filter((event) => event.number === number),
      repository,
    ),
  );
  return { text: lines.join('\n'), after: newest };
}

export function rosterOf(rows: readonly RosterRow[]): Roster {
  return Object.fromEntries(
    rows.filter((row) => !row.ended).map((row) => [row.name, row.kind ?? '']),
  );
}

export function sameRoster(left: Roster, right: Roster): boolean {
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length && names.every((name) => left[name] === right[name])
  );
}

function snapshot(now: Roster): string {
  const names = Object.keys(now).toSorted();
  const busy = names.filter((name) => now[name] !== '');
  const models = busy.map((name) => `${name} (${now[name] ?? ''})`).join(', ');
  return [
    `Terminals on this computer: ${String(names.length)}.`,
    `With a model: ${busy.length === 0 ? 'none' : models}.`,
  ].join('\n');
}

function changeLine(name: string, before: string | undefined, now: string | undefined): string {
  if (before === undefined) {
    return now === '' ? `${name}: connected` : `${name}: connected with ${now ?? ''}`;
  }
  if (now === undefined) return `${name}: disconnected`;
  if (before === '') return `${name}: ${now} started`;
  return now === '' ? `${name}: ${before} stopped` : `${name}: ${before} → ${now}`;
}

export function runnerText(before: Roster | undefined, now: Roster): string {
  if (before === undefined) return snapshot(now);
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].toSorted();
  return names
    .filter((name) => before[name] !== now[name])
    .map((name) => changeLine(name, before[name], now[name]))
    .join('\n');
}
