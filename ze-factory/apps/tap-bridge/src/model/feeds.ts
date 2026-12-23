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
const STAGE_PREFIX = 'stage:';
const WAIT_PREFIX = 'wait:';
const DECIDED_PREFIX = 'decided-by:';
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

function watched(event: RepoEvent): boolean {
  if (STATE_EVENTS.includes(event.event)) return true;
  const label = event.label ?? '';
  return (
    LABEL_SIGNS[event.event] !== undefined &&
    LABEL_PREFIXES.some((prefix) => label.startsWith(prefix))
  );
}

function labelsOf(events: readonly RepoEvent[], name: string, prefix: string): readonly string[] {
  return events
    .filter((event) => event.event === name && (event.label ?? '').startsWith(prefix))
    .map((event) => (event.label ?? '').slice(prefix.length));
}

function stageChange(events: readonly RepoEvent[]): readonly string[] {
  const added = labelsOf(events, 'labeled', STAGE_PREFIX).at(-1);
  const removed = labelsOf(events, 'unlabeled', STAGE_PREFIX).filter((name) => name !== added);
  if (added === undefined) return removed.length === 0 ? [] : [`left ${removed.join(', ')}`];
  return [`${removed.join(', ')}${removed.length === 0 ? '' : ' '}→ **${added}**`];
}

function waitChange(events: readonly RepoEvent[]): readonly string[] {
  const now = events.findLast((event) => (event.label ?? '').startsWith(WAIT_PREFIX));
  if (now === undefined) return [];
  const who = (now.label ?? '').slice(WAIT_PREFIX.length);
  return [now.event === 'labeled' ? `**waits for the ${who}**` : `no longer waits for the ${who}`];
}

function otherChange(events: readonly RepoEvent[]): readonly string[] {
  const names = events.map((event) => event.event);
  const state = ['merged', 'closed', 'reopened'].find((name) => names.includes(name));
  const decided = labelsOf(events, 'labeled', DECIDED_PREFIX).map((who) => `decided by ${who}`);
  return [...(state === undefined ? [] : [`**${state}**`]), ...decided];
}

function plain(text: string): string {
  return text
    .replaceAll(/[[\]`*_<>]/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

function statusLine(events: readonly RepoEvent[], repository: string): readonly string[] {
  const first = events[0];
  const changes = [...stageChange(events), ...waitChange(events), ...otherChange(events)];
  if (first === undefined || changes.length === 0) return [];
  const title = plain(first.title);
  const short = title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title;
  const name = `${first.pull ? 'PR ' : ''}#${String(first.number)}`;
  const link = `${WEB_HOST}/${repository}/issues/${String(first.number)}`;
  return [`- [**${name}**](${link}) ${changes.join(', ')} — ${short}`];
}

export function statusText(
  events: readonly RepoEvent[],
  after: number | undefined,
  repository: string,
): StatusText {
  const newest = Math.max(after ?? 0, ...events.map((event) => event.id));
  if (after === undefined) return { text: '', after: events.length === 0 ? undefined : newest };
  const fresh = events
    .filter((event) => event.id > after && watched(event))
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
  return [
    `**Terminals on this computer: ${String(names.length)}. With a model: ${String(busy.length)}.**`,
    '',
    ...busy.map((name) => `- \`${name}\` runs ${now[name] ?? ''}`),
  ]
    .join('\n')
    .trim();
}

function changeLine(name: string, before: string | undefined, now: string | undefined): string {
  const shown = `- \`${name}\``;
  if (before === undefined) {
    return now === '' ? `${shown} **connected**` : `${shown} **connected** with ${now ?? ''}`;
  }
  if (now === undefined) return `${shown} **disconnected**`;
  if (before === '') return `${shown} ${now} **started**`;
  return now === '' ? `${shown} ${before} **stopped**` : `${shown} ${before} → **${now}**`;
}

export function runnerText(before: Roster | undefined, now: Roster): string {
  if (before === undefined) return snapshot(now);
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].toSorted();
  return names
    .filter((name) => before[name] !== now[name])
    .map((name) => changeLine(name, before[name], now[name]))
    .join('\n');
}
