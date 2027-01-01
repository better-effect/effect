import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobPass } from '@better-effect/zf-job-contract';
import { attempt, DAY_MS, isoOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { DecisionsDone, MissingPart } from './decisions.ts';
import { numbers, part } from './report-lines.ts';
import type { QuestionsStore } from './store.ts';
import type { Morning } from './morning-report.ts';
const DONE = 'This job closed';
const UNCERTAIN = 'It is not known who closed';
const REASONS: readonly (readonly [MissingPart, string])[] = Object.freeze([
  Object.freeze(['answer', 'Need an answer or an act of a person'] as const),
  Object.freeze(['record', 'Need a decision record'] as const),
  Object.freeze(['later-word', 'Have a later comment to review'] as const),
  Object.freeze(['reopened', 'Were reopened'] as const),
  Object.freeze(['dependents', 'Hold other issues'] as const),
  Object.freeze(['enforcement', 'Need an enforcing issue'] as const),
]);
interface History {
  readonly unknown: boolean;
  readonly possible: readonly number[];
  readonly unread: readonly number[];
}
export function closedIn(reports: readonly TrackerComment[]): Set<number> {
  const ids = new Set<number>();
  for (const note of reports) {
    for (const line of note.body.split(/\r?\n/u)) {
      if (!line.startsWith(`- ${DONE} `) && !line.startsWith(`- ${UNCERTAIN} `)) continue;
      for (const hit of line.matchAll(/#(\d+)/gu)) ids.add(Number(hit[1]));
    }
  }
  return ids;
}
function signed(c: TrackerComment, repo: string): boolean {
  if (!c.trusted) return false;
  const [first = '', reply = '', enforced = '', last, ...rest] = c.body.split(/\r?\n/u);
  const target = /^This decision is answered, recorded and enforced: .+, #([1-9]\d*)\.$/u.exec(
    first,
  )?.[1];
  return (
    target !== undefined &&
    reply.startsWith('Answer: https://github.com/') &&
    enforced === `Enforcement: https://github.com/${repo}/issues/${target}` &&
    last === 'Written by the job `questions` of the runner, not by the owner.' &&
    rest.length === 0
  );
}
function sinceOf(reports: readonly TrackerComment[], now: number): string {
  const prior = reports.find(
    (c) => !c.body.split(/\r?\n/u).includes('- Recent closes on other runners not known.'),
  );
  const oldest = reports.at(-1);
  const fallback = oldest ? Date.parse(oldest.createdAt) : now;
  const stamp = /^<!-- decisions: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) -->\r?$/mu.exec(
    prior?.body ?? '',
  )?.[1];
  const at = stamp === undefined ? undefined : Date.parse(stamp);
  const last = prior ? Date.parse(prior.createdAt) : fallback - 7 * DAY_MS;
  const safe = at !== undefined && Number.isFinite(at) ? Math.min(last, at) : last;
  return isoOf(Math.min(now - 7 * DAY_MS, safe) - 1000);
}
function retryIds(reports: readonly TrackerComment[]): number[] {
  const lines = reports[0]?.body.split(/\r?\n/u) ?? [];
  return lines
    .filter((l) => l.startsWith('- Decisions not read '))
    .flatMap((l) => Array.from(l.matchAll(/#([1-9]\d*)/gu), (m) => Number(m[1])))
    .filter(Number.isSafeInteger);
}
function checkPrevious(
  ports: JobPassPorts,
  pass: JobPass,
  ids: readonly number[],
  open: ReadonlySet<number>,
  closed: Set<number>,
): Op<number[]> {
  return op('retry-decision-history')(async (ctx) => {
    const unread: number[] = [];
    for (const n of ids) {
      if (open.has(n) || closed.has(n)) continue;
      if (!pass.mayGoOn()) break;
      const status = await ctx.use(attempt(ports.tracker.issueStanding(n)));
      if (status.kind !== 'ok') unread.push(n);
      else if (!status.value.open) closed.add(n);
    }
    return unread;
  });
}
export function recentCloses(
  ports: JobPassPorts,
  pass: JobPass,
  reports: readonly TrackerComment[],
): Op<History> {
  return op('recent-decision-closes')(async (ctx) => {
    const possible: number[] = [];
    const { tracker } = ports;
    const reported = closedIn(reports);
    const retry = retryIds(reports).filter((n) => !reported.has(n));
    const since = sinceOf(reports, ports.clock.now());
    const issues = await ctx.use(attempt(tracker.issuesWithLabel('kind:decision', since)));
    if (issues.kind !== 'ok') return { unknown: true, possible, unread: retry };
    const closed = new Set(
      issues.value.filter((i) => !i.open && !reported.has(i.number)).map((i) => i.number),
    );
    const open = new Set(issues.value.filter((i) => i.open).map((i) => i.number));
    const unread = await ctx.use(checkPrevious(ports, pass, retry, open, closed));
    for (const n of closed) {
      if (!pass.mayGoOn()) break;
      const notes = await ctx.use(attempt(tracker.comments(n)));
      if (notes.kind !== 'ok') unread.push(n);
      else if (notes.value.some((c) => signed(c, ports.setup.repository))) possible.push(n);
    }
    return { unknown: false, possible, unread };
  });
}
function held({ missing }: DecisionsDone): string[] {
  return REASONS.flatMap(([why, words]) => {
    const ids = [...missing].filter(([, reason]) => reason === why).map(([id]) => id);
    return ids.length === 0
      ? []
      : [
          `${words} (${String(ids.length)}): ${numbers(ids, why !== 'dependents' && why !== 'enforcement')}`,
        ];
  });
}
function decisionList(words: string, ids: readonly number[]): string[] {
  return ids.length === 0 ? [] : [`${words} ${String(ids.length)}: ${numbers(ids, true)}`];
}
export function decisionLines(
  { board, decisions }: Morning,
  store: QuestionsStore,
  history: History,
  reported: ReadonlySet<number>,
): string[] {
  const open = new Set(board.issues.map((i) => i.number));
  const confirmed = new Set([...(store.closed ?? []), ...decisions.closed]);
  const possible = new Set([
    ...(store.closing ?? []).filter((n) => !open.has(n)),
    ...history.possible,
  ]);
  const unread = new Set([...history.unread, ...decisions.unread]);
  return part('Decisions', [
    ...decisionList(
      DONE,
      [...confirmed].filter((n) => !reported.has(n)),
    ),
    ...decisionList(
      UNCERTAIN,
      [...possible].filter((n) => !confirmed.has(n) && !reported.has(n)),
    ),
    ...(history.unknown ? ['Recent closes on other runners not known.'] : []),
    ...decisionList('Ready, waiting for permission to close', decisions.ready),
    ...decisionList(
      'Outside the close pass',
      [...decisions.missing].flatMap(([n, why]) => (why === 'not-open' ? [n] : [])),
    ),
    ...held(decisions),
    ...decisionList(
      'GitHub did not close these decisions. The next pass retries',
      decisions.failed,
    ),
    ...decisionList('Decisions not read', [...unread]),
  ]);
}
