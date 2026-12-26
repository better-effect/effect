import { isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { actingLogin, NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { byText, isClaim, makerOf, markerText, runOf } from './markers.ts';
import type { Maker } from './markers.ts';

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
  readonly used: readonly number[];
}

export interface RunNote {
  readonly id: number;
  readonly number: number;
  readonly stage: string | undefined;
  readonly who: string;
  readonly what: string;
  readonly cost: string | undefined;
  readonly time: string | undefined;
}

export interface Runs {
  readonly runs: readonly RunNote[];
  readonly after: number | undefined;
}

export interface Note {
  readonly text: string;
  readonly by: string;
}

interface Change {
  readonly head: string;
  readonly what?: string | undefined;
  readonly from?: string | undefined;
}

export interface Runner {
  readonly model: string;
  readonly task: string;
}

export type Roster = Readonly<Record<string, Runner>>;

export interface RosterRow {
  readonly name: string;
  readonly where: string | undefined;
  readonly summary: string | undefined;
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
const NOTE_MAX = 200;
const STAGE_ORDER: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
]);
const STAGE_WORK: Readonly<Record<string, string>> = Object.freeze({
  plan: 'a worker writes the plan',
  'plan-review': 'a reviewer checks the plan',
  red: 'a worker writes the failing tests',
  'red-review': 'a reviewer checks the tests',
  green: 'a worker writes the code',
  'code-review': 'a reviewer checks the code',
  merge: 'it waits for the merge',
  approval: 'it waits for the approval of the owner',
  decide: 'it waits for a decision',
});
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

function stagesOf(events: readonly RepoEvent[], name: string): readonly RepoEvent[] {
  return events.filter(
    (event) => event.event === name && (event.label ?? '').startsWith(STAGE_PREFIX),
  );
}

function stageName(event: RepoEvent | undefined): string | undefined {
  return event?.label?.slice(STAGE_PREFIX.length);
}

function stageChange(fresh: readonly RepoEvent[], known: readonly RepoEvent[]): readonly Change[] {
  const added = stagesOf(fresh, 'labeled').at(-1);
  const now = stageName(added);
  if (added === undefined || now === undefined) return [];
  const left = stagesOf(fresh, 'unlabeled').findLast((event) => stageName(event) !== now);
  const earlier = stagesOf(known, 'labeled').findLast((event) => event.id < added.id);
  const from = stageName(left) ?? stageName(earlier);
  const what = STAGE_WORK[now];
  if (from === undefined || from === now) return [{ head: `now in ${now}`, what }];
  const back = STAGE_ORDER.indexOf(now) < STAGE_ORDER.indexOf(from);
  const bothKnown = STAGE_ORDER.includes(now) && STAGE_ORDER.includes(from);
  const head = back && bothKnown ? `sent back from ${from} to ${now}` : `${from} → ${now}`;
  return [{ head, what, from }];
}

function waitChange(events: readonly RepoEvent[]): readonly Change[] {
  const now = events.findLast((event) => (event.label ?? '').startsWith(WAIT_PREFIX));
  if (now === undefined) return [];
  const who = (now.label ?? '').slice(WAIT_PREFIX.length);
  const head = now.event === 'labeled' ? `waits for the ${who}` : `no longer waits for the ${who}`;
  return [{ head }];
}

function otherChange(events: readonly RepoEvent[]): readonly Change[] {
  const names = events.map((event) => event.event);
  const state = ['merged', 'closed', 'reopened'].find((name) => names.includes(name));
  const decided = labelsOf(events, 'labeled', DECIDED_PREFIX).map((who) => `decided by ${who}`);
  return [...(state === undefined ? [] : [state]), ...decided].map((head) => ({ head }));
}

function plain(text: string): string {
  return text
    .replaceAll(/[[\]`*_<>]/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

interface Subject {
  readonly number: number;
  readonly title: string;
  readonly pull: boolean;
}

function headOf(subject: Subject, repository: string, change: string): readonly string[] {
  const title = plain(subject.title);
  const short = title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title;
  const name = `${subject.pull ? 'PR ' : ''}#${String(subject.number)}`;
  const link = `${WEB_HOST}/${repository}/issues/${String(subject.number)}`;
  const head = `**[${name}](${link}) · ${change}**`;
  return short === '' ? [head] : [`${head}\\`, `*${short}*`];
}

function item(label: string, value: string | undefined): readonly string[] {
  return value === undefined || value === '' ? [] : [`- **${label}:** ${value}`];
}

function costOf(run: RunNote | undefined): readonly string[] {
  if (run?.cost === undefined) return item('Time', run?.time);
  return item('Cost', [run.cost, ...(run.time === undefined ? [] : [run.time])].join(', '));
}

interface Block {
  readonly text: string;
  readonly used: number | undefined;
}

function makerLine(note: Note | undefined, run: RunNote | undefined): string | undefined {
  return note === undefined || note.by === '' ? run?.who : note.by;
}

function runOfStage(run: RunNote | undefined, changes: readonly Change[]): RunNote | undefined {
  const from = changes.find((change) => change.from !== undefined)?.from;
  return run !== undefined && run.stage === from ? run : undefined;
}

function statusBlock(
  fresh: readonly RepoEvent[],
  known: readonly RepoEvent[],
  repository: string,
  more: { readonly note: Note | undefined; readonly run: RunNote | undefined },
): readonly Block[] {
  const first = fresh[0];
  const changes = [...stageChange(fresh, known), ...waitChange(fresh), ...otherChange(fresh)];
  if (first === undefined || changes.length === 0) return [];
  const run = runOfStage(more.run, changes);
  const lines = [
    ...headOf(first, repository, changes.map((change) => change.head).join(', ')),
    ...item('What', changes.find((change) => change.what !== undefined)?.what),
    ...item('Last note', more.note?.text),
    ...item('Who', makerLine(more.note, run)),
    ...costOf(run),
  ];
  return [{ text: lines.join('\n'), used: run?.id }];
}

export type Notes = Readonly<Record<number, Note>>;

interface Said {
  readonly id: number;
  readonly number: number;
  readonly login: string;
  readonly first: string;
}

function saidOf(comment: unknown, trust: AuthorTrust): readonly Said[] {
  const place = propertyOf(comment, 'issue_url', isString) ?? '';
  const number = Number(place.slice(place.lastIndexOf('/') + 1));
  if (!Number.isInteger(number) || number < 1) return [];
  const login = propertyOf(propertyOf(comment, 'user', isRecord), 'login', isString) ?? '';
  const first = (propertyOf(comment, 'body', isString) ?? '').split('\n')[0] ?? '';
  const id = propertyOf(comment, 'id', isNumber) ?? 0;
  return [{ id, number, login: actingLogin(login, trust), first: first.trim() }];
}

function siblingsOf(events: readonly RepoEvent[], number: number): readonly number[] {
  const title = events.find((event) => event.number === number)?.title ?? '';
  if (title === '') return [number];
  return [number, ...events.filter((event) => event.title === title).map((event) => event.number)];
}

function makerFor(said: readonly Said[], index: number, events: readonly RepoEvent[]): Maker {
  const marker = said[index];
  const own = makerOf(marker?.first ?? '');
  if (marker === undefined || (own.worker !== undefined && own.model !== undefined)) return own;
  const near = siblingsOf(events, marker.number);
  const claim = said
    .slice(index + 1)
    .find(
      (older) =>
        isClaim(older.first) && older.login === marker.login && near.includes(older.number),
    );
  const claimed = makerOf(claim?.first ?? '');
  return { worker: own.worker ?? claimed.worker, model: own.model ?? claimed.model };
}

function cut(text: string): string {
  const line = plain(text);
  return line.length > NOTE_MAX ? `${line.slice(0, NOTE_MAX)}…` : line;
}

export function notesOf(
  comments: readonly unknown[],
  events: readonly RepoEvent[] = [],
  trust: AuthorTrust = NO_TRUSTED_LOGINS,
): Notes {
  const said = comments.flatMap((comment) => saidOf(comment, trust));
  const notes: Record<number, Note> = {};
  for (const [index, entry] of said.entries()) {
    const told = markerText(entry.first);
    if (told === undefined || notes[entry.number] !== undefined) continue;
    const by = plain(byText(makerFor(said, index, events), entry.login));
    notes[entry.number] = { text: cut(told), by: by.replace(/^by /u, '') };
  }
  return notes;
}

export function statusText(
  events: readonly RepoEvent[],
  after: number | undefined,
  repository: string,
  notes: Notes = {},
  runs: readonly RunNote[] = [],
): StatusText {
  const newest = Math.max(after ?? 0, ...events.map((event) => event.id));
  if (after === undefined) {
    return { text: '', after: events.length === 0 ? undefined : newest, used: [] };
  }
  const known = events.filter(watched).toSorted((left, right) => left.id - right.id);
  const fresh = known.filter((event) => event.id > after);
  const numbers = [...new Set(fresh.map((event) => event.number))];
  const blocks = numbers.flatMap((number) => {
    const near = siblingsOf(events, number);
    return statusBlock(
      fresh.filter((event) => event.number === number),
      known.filter((event) => event.number === number),
      repository,
      { note: notes[number], run: runs.findLast((run) => near.includes(run.number)) },
    );
  });
  return {
    text: blocks.map((block) => block.text).join('\n\n'),
    after: newest,
    used: blocks.flatMap((block) => (block.used === undefined ? [] : [block.used])),
  };
}

const FREE = 'free';
const TASK: Readonly<RegExp> = Object.freeze(/^#(\d+) (\S+)/u);
const TASK_WORDS: Readonly<Record<string, string>> = Object.freeze({
  plan: 'writes the plan of',
  'plan-review': 'reviews the plan of',
  red: 'writes the failing tests of',
  'red-review': 'reviews the tests of',
  green: 'writes the code of',
  'code-review': 'reviews the code of',
  merge: 'merges',
  job: 'runs a team job on',
});

function taskOf(summary: string | undefined): string {
  const text = (summary ?? '').trim();
  const found = TASK.exec(text);
  if (found === null || text.endsWith(` ${FREE}`)) return FREE;
  return `#${found[1] ?? ''} ${found[2] ?? ''}`;
}

function modelOf(row: RosterRow): string {
  const where = (row.where ?? '').replace(/\s*\([^)]*\)\s*$/u, '').trim();
  const model = where.startsWith(`${row.name} `) ? where.slice(row.name.length + 1) : '';
  return plain(model);
}

export function rosterOf(rows: readonly RosterRow[]): Roster {
  return Object.fromEntries(
    rows
      .filter((row) => !row.ended)
      .map((row) => [row.name, { model: modelOf(row), task: taskOf(row.summary) }]),
  );
}

export function sameRoster(left: Roster, right: Roster): boolean {
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length &&
    names.every(
      (name) => left[name]?.model === right[name]?.model && left[name]?.task === right[name]?.task,
    )
  );
}

function whoOf(name: string, runner: Runner): string {
  return `**${plain(name)}**${runner.model === '' ? '' : ` (${runner.model})`}`;
}

function doingOf(runner: Runner, repository: string): string {
  const found = TASK.exec(runner.task);
  if (found === null) return 'is free';
  const [, number = '', stage = ''] = found;
  const link = `[#${number}](${WEB_HOST}/${repository}/issues/${number})`;
  const words = TASK_WORDS[stage];
  return words === undefined ? `works on ${link} (${plain(stage)})` : `${words} ${link}`;
}

function snapshot(now: Roster, owner: string, repository: string): string {
  const names = Object.keys(now).toSorted();
  const busy = names.filter((name) => now[name]?.task !== FREE);
  const counts = `${String(busy.length)} at work, ${String(names.length - busy.length)} free`;
  return [
    `**Workers of ${plain(owner)} on this computer: ${String(names.length)} — ${counts}**`,
    '',
    ...names.flatMap((name) => {
      const runner = now[name];
      return runner === undefined
        ? []
        : [`- ${whoOf(name, runner)} ${doingOf(runner, repository)}`];
    }),
  ]
    .join('\n')
    .trim();
}

function changeLine(
  name: string,
  before: Runner | undefined,
  now: Runner | undefined,
  repository: string,
): readonly string[] {
  if (now === undefined) return [`- **${plain(name)}** disconnected`];
  const who = whoOf(name, now);
  if (before === undefined) return [`- ${who} connected and ${doingOf(now, repository)}`];
  if (before.task !== now.task) return [`- ${who} ${doingOf(now, repository)}`];
  if (before.model === now.model) return [];
  return [`- ${who} changed its model from ${before.model === '' ? 'none' : before.model}`];
}

export function runnerText(
  before: Roster | undefined,
  now: Roster,
  owner: string,
  repository: string,
): string {
  if (before === undefined) return snapshot(now, owner, repository);
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].toSorted();
  return names.flatMap((name) => changeLine(name, before[name], now[name], repository)).join('\n');
}

export function runsOf(
  comments: readonly unknown[],
  after: number | undefined,
  trust: AuthorTrust = NO_TRUSTED_LOGINS,
): Runs {
  const said = comments.flatMap((comment) => saidOf(comment, trust));
  const newest = Math.max(after ?? 0, ...said.map((entry) => entry.id));
  if (after === undefined) return { runs: [], after: said.length === 0 ? undefined : newest };
  const runs = said
    .filter((entry) => entry.id > after)
    .toSorted((left, right) => left.id - right.id)
    .flatMap((entry) => {
      const run = runOf(entry.first);
      if (run === undefined) return [];
      return [
        {
          id: entry.id,
          number: run.issue ?? entry.number,
          stage: run.stage,
          who: plain(byText(run.maker, entry.login)).replace(/^by /u, ''),
          what: plain(run.told),
          cost: run.cost,
          time: run.time,
        },
      ];
    });
  return { runs, after: newest };
}

export function runText(
  runs: readonly RunNote[],
  repository: string,
  events: readonly RepoEvent[] = [],
): string {
  return runs
    .map((run) => {
      const title = events.find((event) => event.number === run.number)?.title ?? '';
      return [
        ...headOf({ number: run.number, title, pull: false }, repository, 'run ended'),
        ...item('What', run.what),
        ...item('Who', run.who),
        ...costOf(run),
      ].join('\n');
    })
    .join('\n\n');
}
