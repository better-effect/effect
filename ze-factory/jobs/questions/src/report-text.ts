import { DAY_MS } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { Morning } from './morning-report.ts';
import { minuteOf } from './queue-body.ts';
import { runnerGapsOf } from './runner-gaps.ts';
import { silentMachinesOf } from './silent-machines.ts';
import { brief, count, part } from './report-lines.ts';
import type { WaitFacts } from './waits.ts';
import type { SettledLink } from './store.ts';
const LOG_NAMED_AT = 1800;
export function activityLines(logs: Morning['logs'], now: number, from: number): string[] {
  if (!logs) return ['Runner activity not known.'];
  const silent = silentMachinesOf(logs.comments, now).map(
    ({ machine, since }) =>
      `**The runner on ${brief(machine)} is silent since ${minuteOf(since)}. Start it again.**`,
  );
  const gaps = runnerGapsOf(logs.comments, from).map(
    (g) => `No runner worked from ${minuteOf(g.from)} to ${minuteOf(g.until)}.`,
  );
  return [...silent, ...gaps];
}
function sizeLines({ board, logs }: Morning, queue: number): string[] {
  return [logs?.open, queue].flatMap((n) => {
    const row = board.issues.find((i) => i.number === n);
    const name = n === queue ? 'Question queue' : 'Sweep log';
    if (row?.comments === undefined) return [`${name} comment count not known.`];
    if (row.comments < LOG_NAMED_AT) return [];
    const step = n === queue ? ' Change questionQueue to its new number.' : '';
    return [
      `${name} #${String(row.number)} has ${String(row.comments)} comments. A person or the desk files the next log.${step}`,
    ];
  });
}
function actionOf(w: WaitFacts): string | undefined {
  if (!w.replies || w.unread === true) return undefined;
  if (w.toMerge !== undefined) return `Merge #${String(w.toMerge)} for #${String(w.number)}`;
  const id = `#${String(w.number)}: ${brief(w.said)}`;
  if (w.part === 'Questions') return `Answer ${id}`;
  if (w.part === 'A person acts') return `Act on ${id}`;
  if (w.part === 'Escalations') return `Resolve ${id}`;
  return undefined;
}
function countText(waits: readonly WaitFacts[]): string {
  if (waits.length === 0) return 'Nothing waits for you.';
  const acts = waits.filter((w) => actionOf(w) !== undefined);
  const n = (name: WaitFacts['part']) => acts.filter((w) => w.part === name).length;
  const unknown = waits.filter(
    (w) => w.unknownMerge === true && w.unread !== true && w.replies !== undefined,
  ).length;
  const unread = waits.filter((w) => !w.replies || w.unread === true).length;
  const rest = waits.length - acts.length - unknown - unread;
  const counts = [
    count(n('Questions'), 'question'),
    count(n('A person acts'), 'act'),
    count(n('Escalations'), 'escalation'),
    count(n('Merges'), 'merge'),
  ];
  if (unknown > 0) counts.push(`${count(unknown, 'merge state')} not known`);
  if (unread > 0) counts.push(`${count(unread, 'wait')} not read`);
  if (rest > 0) counts.push(count(rest, 'other'));
  return `In the queue: ${counts.join(', ')}.`;
}
export function firstLines(input: Morning, queue: number, repo: string): string[] {
  const p0 = new Set(
    input.board.issues.filter((i) => i.labels.includes('priority:P0')).map((i) => i.number),
  );
  const acts = input.waits.flatMap((w) => {
    const text = actionOf(w);
    const urgent = p0.has(w.number);
    if (text === undefined || (!urgent && w.blocking === 0)) return [];
    const held = w.blocking === 0 ? '' : ` (${count(w.blocking, 'issue')} waiting)`;
    return [{ urgent, blocking: w.blocking, line: `${urgent ? 'P0 ' : ''}${text}${held}` }];
  });
  const sorted = acts.toSorted((a, b) =>
    a.urgent === b.urgent ? b.blocking - a.blocking : Number(b.urgent) - Number(a.urgent),
  );
  const total = `${countText(input.waits)} https://github.com/${repo}/issues/${String(queue)}`;
  return part('Do first', [
    ...sizeLines(input, queue),
    ...sorted.slice(0, 5).map((a) => a.line),
    total,
  ]);
}
export function announced(reports: readonly TrackerComment[]): Set<string> {
  const seen = new Set<string>();
  for (const c of reports) {
    for (const line of c.body.split(/\r?\n/u)) {
      if (!/^- Q\d+ by /u.test(line)) continue;
      const url = /https:\/\/github\.com\/[^\s]+#issuecomment-\d+$/u.exec(line.trimEnd())?.[0];
      if (url !== undefined) seen.add(url);
    }
  }
  return seen;
}
export function recent(links: readonly SettledLink[], now: number): SettledLink[] {
  return [...new Map(links.map((l) => [l.url, l])).values()]
    .filter((l) => Date.parse(l.at) > now - 7 * DAY_MS)
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
export function replyLines(
  waits: readonly WaitFacts[],
  freed: readonly SettledLink[],
  reports: readonly TrackerComment[],
  now: number,
): string[] {
  const seen = announced(reports);
  const known = recent([...freed, ...waits.flatMap((w) => w.replies?.settled ?? [])], now).filter(
    (l) => !seen.has(l.url),
  );
  const settled = known
    .slice(0, 10)
    .map(
      (l) =>
        `Q${l.question} by ${brief(l.rule)} on #${String(l.issue)}: ${brief(l.title)} ${l.url}`,
    );
  const answered = waits.flatMap((w) =>
    w.replies?.answered ? [`#${String(w.number)}: ${w.replies.answered.url}`] : [],
  );
  const unknown = waits
    .filter((w) => !w.replies || w.replies.unknown === true || w.unread === true)
    .map((w) => `#${String(w.number)}`);
  if (unknown.length > 0) {
    const line = `Replies not known for ${unknown.join(', ')}.`;
    settled.push(line);
    answered.push(line);
  }
  return [
    ...part('Settled without you', settled),
    ...part('You answered, but the label is still on', answered),
  ];
}
