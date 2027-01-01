import { attempt, DAY_MS, isoOf, oldestFirst } from '@better-effect/zf-model';
import { storeOf } from './store.ts';
import type { QuestionsStore, SettledLink } from './store.ts';
import { brief, count, part } from './report-lines.ts';
import { activityLines, firstLines, replyLines, announced, recent } from './report-text.ts';
import { closedIn, decisionLines, recentCloses } from './report-decisions.ts';
import { teamLines } from './report-jobs.ts';
import { pullLines } from './report-pulls.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPass, JobPassPorts, JobFault } from '@better-effect/zf-job-contract';
import type { TrackerComment, BoardIssue, BoardPull } from '@better-effect/zf-model';
import type { DecisionsDone } from './decisions.ts';
import type { SweepLogs } from './silent-machines.ts';
import type { WaitFacts } from './waits.ts';
export const REPORT_HOUR_UTC = 5;
export interface Morning {
  readonly board: { readonly issues: readonly BoardIssue[]; readonly pulls: readonly BoardPull[] };
  readonly waits: readonly WaitFacts[];
  readonly decisions: DecisionsDone;
  readonly logs: SweepLogs | undefined;
  readonly pass: JobPass;
}
const MARKER = Object.freeze(/^MORNING REPORT (\d{4}-\d{2}-\d{2})(?:\s|$)/u);
function dayOf(note: TrackerComment): string | undefined {
  return note.trusted ? MARKER.exec(note.body)?.[1] : undefined;
}
export function reportDue(now: number, comments: readonly TrackerComment[]): string | undefined {
  const day = isoOf(now).slice(0, 10);
  return new Date(now).getUTCHours() < REPORT_HOUR_UTC || comments.some((c) => dayOf(c) === day)
    ? undefined
    : day;
}
function lastRevision(reports: readonly TrackerComment[]): string | undefined {
  const tail = reports[0]?.body.trimEnd().split(/\r?\n/u).at(-1) ?? '';
  return /^<!-- main: ([0-9a-f]{40}) -->$/u.exec(tail)?.[1];
}
interface Merged {
  readonly sha: string | undefined;
  readonly commits: readonly string[] | undefined;
}
function readMerged(ports: JobPassPorts, previous: string | undefined): Op<Merged> {
  return op('morning-commits')(async (ctx) => {
    const unknown = { sha: previous, commits: undefined };
    const { git } = ports;
    if ((await ctx.use(attempt(git.fetch()))).kind !== 'ok') return unknown;
    const head = await ctx.use(attempt(git.revParse('origin/main')));
    if (head.kind !== 'ok' || head.value === undefined || !/^[a-f0-9]{40}$/u.test(head.value))
      return unknown;
    if (previous === undefined) return { sha: head.value, commits: undefined };
    const log = await ctx.use(
      attempt(git.log(ports.setup.mainClone, `${previous}..${head.value}`)),
    );
    return log.kind === 'ok' ? { sha: head.value, commits: log.value } : unknown;
  });
}
function mergedLines({ commits }: Merged): string[] {
  if (!commits) return part('Merged', ['Changes not known.']);
  const titles = commits.map((l) => l.replace(/^[a-f0-9]+\s+/u, ''));
  const features = titles.filter((l) => /^feat(?:\([^)]+\))?!?:/u.test(l));
  const fixes = titles.filter((l) => /^fix(?:\([^)]+\))?!?:/u.test(l));
  const others = titles.length - features.length - fixes.length;
  const totals = [
    count(features.length, 'feature'),
    count(fixes.length, 'repair'),
    count(others, 'other'),
  ];
  return part('Merged', [
    `${count(titles.length, 'change')} since the last report: ${totals.join(', ')}`,
    ...features.slice(0, 5).map(brief),
  ]);
}
function orderOf(notes: readonly TrackerComment[]): TrackerComment[] {
  return notes
    .filter((c) => dayOf(c) !== undefined)
    .toSorted(oldestFirst)
    .toReversed();
}
export function freedAfter(
  links: readonly SettledLink[],
  waits: readonly WaitFacts[],
  freed: ReadonlySet<number>,
  now: number,
): readonly SettledLink[] {
  const added = waits.flatMap((w) => (freed.has(w.number) ? (w.replies?.settled ?? []) : []));
  return recent([...links, ...added], now).slice(0, 50);
}
function storeAfter(
  store: QuestionsStore,
  notes: readonly TrackerComment[],
  day: string,
  now: number,
): QuestionsStore {
  const reports = orderOf(notes);
  const ids = closedIn(reports);
  const known = announced(reports);
  return {
    ...store,
    reportDay: day,
    closed: (store.closed ?? []).filter((n) => !ids.has(n)),
    closing: (store.closing ?? []).filter((n) => !ids.has(n)),
    freed: recent(store.freed ?? [], now)
      .filter((l) => !known.has(l.url))
      .slice(0, 50),
  };
}
interface ReportFacts {
  readonly ports: JobPassPorts;
  readonly now: number;
  readonly day: string;
  readonly reports: readonly TrackerComment[];
  readonly store: QuestionsStore;
}
function reportOf(input: Morning, facts: ReportFacts): Op<string> {
  return op('morning-text')(async (ctx) => {
    const { ports, now, day, reports, store } = facts;
    const { repository, config } = ports.setup;
    const reported = closedIn(reports);
    const history = await ctx.use(recentCloses(ports, input.pass, reports));
    const merged = await ctx.use(readMerged(ports, lastRevision(reports)));
    const prior = reports.find((c) => !c.body.includes('Runner activity not known.'));
    const from = prior ? Date.parse(prior.createdAt) : now - 7 * DAY_MS;
    return [
      `MORNING REPORT ${day} (job questions)`,
      ...activityLines(input.logs, now, from),
      ...firstLines(input, config.questionQueue, repository),
      ...decisionLines(input, store, history, reported),
      ...replyLines(input.waits, store.freed ?? [], reports, now),
      ...pullLines(input.board),
      ...mergedLines(merged),
      ...teamLines(input, now),
      ...(history.unknown ? [] : [`<!-- decisions: ${isoOf(now)} -->`]),
      ...(merged.sha !== undefined ? ['', `<!-- main: ${merged.sha} -->`] : []),
    ].join('\n');
  });
}
function publish(input: Morning, facts: ReportFacts): Op<readonly TrackerComment[]> {
  return op('morning-publish')(async (ctx) => {
    const { ports, day } = facts;
    const { tracker } = ports;
    const queue = ports.setup.config.questionQueue;
    const text = await ctx.use(reportOf(input, facts));
    if (!input.pass.mayGoOn()) return [];
    const check = await ctx.use(attempt(tracker.comments(queue)));
    if (check.kind !== 'ok') return [];
    if (check.value.some((c) => dayOf(c) === day)) return check.value;
    if (!input.pass.mayGoOn() || reportDue(ports.clock.now(), []) !== day) return [];
    const written = await ctx.use(attempt(tracker.postComment(queue, text)));
    if (written.kind !== 'ok') return [];
    const confirmed = await ctx.use(attempt(tracker.comments(queue)));
    return confirmed.kind === 'ok' ? confirmed.value : [];
  });
}
export function sayMorning(ports: JobPassPorts, input: Morning): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('morning-report')(async (ctx) => {
    const now = ports.clock.now();
    const day = reportDue(now, []);
    if (day === undefined || !input.pass.mayGoOn()) return false;
    const store = storeOf(await ctx.use(ports.store.read()));
    if (store.reportDay === day) return false;
    const read = await ctx.use(attempt(ports.tracker.comments(ports.setup.config.questionQueue)));
    if (read.kind !== 'ok') return false;
    const reports = orderOf(read.value);
    const notes = reports.some((c) => dayOf(c) === day)
      ? reports
      : await ctx.use(publish(input, { ports, now, day, reports, store }));
    if (!notes.some((c) => dayOf(c) === day)) return false;
    await ctx.use(ports.store.write(storeAfter(store, notes, day, now)));
    return true;
  });
}
