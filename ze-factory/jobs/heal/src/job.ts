import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { closesLineOf } from '@better-effect/tools-pick';
import { oneLineOf } from '@better-effect/zf-job-contract';
import type {
  JobFault,
  JobPass,
  JobPassPorts,
  JobPlugin,
  PassPlan,
} from '@better-effect/zf-job-contract';
import { DAY_MS, HOUR_MS, isoOf, tried } from '@better-effect/zf-model';
import type { Board, BoardIssue, BoardPull } from '@better-effect/zf-model';
import { withCauses } from './causes.ts';
import {
  ABOUT,
  HITS_PER_PASS,
  WEEKLY_ABOUT,
  countOf,
  entriesOf,
  hitsOf,
  issueKey,
  keptRead,
  marksOf,
  mergedRead,
  newOf,
  oldAbout,
} from './hits.ts';
import type { Found } from './hits.ts';
import { optionProblems, optionsOf } from './options.ts';
import type { HealOptions } from './options.ts';
import type { IssueRecord } from './record.ts';
import { isStage } from './runs.ts';
import { gatesOf, longClaimOf, windowRuns } from './signs.ts';
import type { IssueFacts } from './signs.ts';
import { storeOf } from './store.ts';
import type { HealStore } from './store.ts';
import { readRecords } from './label-differs.ts';
import type { Records } from './label-differs.ts';
import { walk } from './walk.ts';
import type { Walked } from './walk.ts';

const TITLE_MAX = 120;
const WEEK_MS = 7 * DAY_MS;
const SESSION_GAP_MS = 4 * HOUR_MS;

interface Refs {
  readonly lone: readonly string[];
  readonly twice: ReadonlyMap<number, readonly string[]>;
}

function unmarkedOf(ref: string, walked: Walked) {
  const [, stage = '', digits = ''] = /(?:^|\/)claim\/(.+)-(\d+)$/u.exec(ref) ?? [];
  const number = Number(digits);
  const record = walked.records.get(number);
  if (record === undefined || !isStage(stage) || record.claimStages.includes(stage)) {
    return undefined;
  }
  return { number, stage, judged: !walked.unread.has(number) };
}

function refsOf(board: Board, walked: Walked, before: readonly string[]): Refs {
  const lone: string[] = [];
  const twice = new Map<number, string[]>();
  for (const ref of board.claimRefs) {
    const found = unmarkedOf(ref, walked);
    if (found === undefined) continue;
    const { number, stage, judged } = found;
    const known = before.includes(ref);
    if (judged || known) lone.push(ref);
    if (judged && known) twice.set(number, [...(twice.get(number) ?? []), stage]);
  }
  return { lone, twice };
}

function factsOf(walked: Walked, refs: Refs, now: number): readonly IssueFacts[] {
  return walked.set.flatMap((issue) => {
    const record = walked.records.get(issue.number);
    if (record === undefined) return [];
    const loneStages = refs.twice.get(issue.number) ?? [];
    const old = walked.unread.has(issue.number);
    const facts = { ...record, labels: issue.labels, loneStages, old, now };
    return [{ ...facts, runs: windowRuns(facts) }];
  });
}

function closedOf(pulls: readonly BoardPull[], issues: readonly BoardIssue[]): string {
  const open = new Set(issues.map((issue) => issue.number));
  const closed = pulls.flatMap((pull) => {
    const issue = closesLineOf(pull.body);
    return issue === undefined || open.has(issue) ? [] : [`#${String(issue)}`];
  });
  return closed.length === 0 ? '' : `, closed with an open PR: ${closed.join(' ')}`;
}

interface Sending extends Found {
  readonly weekly: boolean;
  readonly notRead: number;
}

function factsOfRun(run: object): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(run).filter(([key]) => key !== 'cause' && key !== 'note'),
  );
}

function aboutOf({ hits, weekly }: Sending): string {
  const old = hits.flatMap((hit) => (hit.old ? [hit.issue] : []));
  const olds = old.length === 0 ? [] : [oldAbout(old)];
  return [ABOUT, ...olds, ...(weekly ? [WEEKLY_ABOUT] : [])].join('\n');
}

function inputOf(found: Sending, issues: readonly BoardIssue[], now: number): PassPlan {
  const { gates, claims, weekly, notRead } = found;
  const titles = new Map(issues.map((issue) => [issue.number, issue.title]));
  const hits = found.hits.map(({ issue, stage, signs, comment, cause, runs }) => ({
    issue,
    title: oneLineOf(titles.get(issue) ?? '', TITLE_MAX),
    stage,
    signs: signs.map(({ sign, facts }) => ({ sign, facts })),
    ...(comment === undefined ? {} : { comment }),
    cause,
    runs: runs.map((run) => factsOfRun(run)),
  }));
  return {
    kind: 'ask-model',
    inputs: [
      {
        kind: 'file',
        name: 'hits.json',
        about: aboutOf(found),
        value: {
          version: 1,
          at: isoOf(now),
          hits,
          gates,
          claims,
          weekly,
          notRead,
        },
      },
    ],
  };
}

function settled(ports: JobPassPorts, store: HealStore): Op<HealStore, JobFault> {
  return op<{ errors: JobFault }>('heal-settled')(async (ctx): Promise<HealStore> => {
    const { sent } = store;
    if (sent === null) return store;
    const done = await ctx.use(tried(ports.completed(sent.runId)));
    if (!done.ok || !done.value) return { ...store, sent: null };
    return {
      ...store,
      sent: null,
      read: mergedRead(store.read, sent.entries),
      weeklyAt: sent.weekly ? sent.at : store.weeklyAt,
    };
  });
}

function recordsOf(walked: Walked): Readonly<Record<string, IssueRecord>> {
  return Object.fromEntries([...walked.records].map(([n, record]) => [String(n), record]));
}

function hasRested(sessionAt: number | null, now: number): boolean {
  const since = now - (sessionAt ?? 0);
  return since < 0 || since >= SESSION_GAP_MS;
}

function isWeeklyDue(options: HealOptions, weeklyAt: number | null, now: number): boolean {
  return options.weeklyPart && weeklyAt !== null && now - weeklyAt >= WEEK_MS;
}

interface Quiet {
  readonly walked: Walked;
  readonly seen: Found;
  readonly waiting: number | undefined;
}

function summaryOf({ walked, seen, waiting }: Quiet, closed: string): string {
  const waits = waiting === undefined ? '' : `, ${String(waiting)} wait for the next session`;
  const { size } = walked.unread;
  const unread = size === 0 ? '' : `, ${String(size)} not read`;
  return `${String(walked.set.length)} issues, ${String(walked.read)} read, ${String(seen.hits.length)} with a sign, 0 sent${waits}${unread}${closed}`;
}

function recordSummary({ differs, failed }: Records): string {
  const numbers = [...differs.keys()]
    .toSorted((a, b) => a - b)
    .slice(0, 10)
    .map((n) => `#${String(n)}`);
  const hits =
    numbers.length > 0 ? `, label-differs: ${String(differs.size)} (${numbers.join(', ')})` : '';
  return failed > 0 ? `${hits}, ${String(failed)} records not read` : hits;
}
function healPass(ports: JobPassPorts, pass: JobPass): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('heal-pass')(async (ctx): Promise<PassPlan> => {
    const now = ports.clock.now();
    const options = optionsOf(ports.setup.options);
    const { board } = await ctx.use(ports.board(now));
    const store = await ctx.use(settled(ports, storeOf(await ctx.use(ports.store.read()))));
    const walked = await ctx.use(walk(ports, { issues: board.issues, held: store.facts, pass }));
    const refs = refsOf(board, walked, store.loneRefs);
    const audit = await ctx.use(readRecords(ports, pass, { board, walked, held: store.records }));
    const all = factsOf(walked, refs, now).map((f) => ({
      ...f,
      labelDiffers: audit.differs.get(f.number),
    }));
    const seen: Found = {
      hits: hitsOf(all, options),
      gates: gatesOf(all),
      claims: all.flatMap((facts) => longClaimOf(facts) ?? []),
    };
    const issues = new Set(walked.set.map((issue) => issueKey(issue.number)));
    const shown = new Set(marksOf(seen).map(({ key }) => key));
    const unread = new Set([...walked.unread].map((number) => issueKey(number)));
    const read = keptRead(store.read, shown, { issues, unread, now, unrecorded: audit.unjudged });
    const weeklyAt = options.weeklyPart ? (store.weeklyAt ?? now) : store.weeklyAt;
    const fresh = newOf(seen, read);
    const found: Sending = {
      ...fresh,
      hits: fresh.hits.slice(0, HITS_PER_PASS),
      weekly: isWeeklyDue(options, weeklyAt, now),
      notRead: walked.unread.size,
    };
    const waits = countOf(fresh) > 0 || found.weekly;
    const starts = waits && hasRested(store.sessionAt, now);
    const entries = entriesOf(found, now);
    const sent = starts ? { runId: pass.runId, at: now, weekly: found.weekly, entries } : null;
    const next: HealStore = {
      version: 1,
      records: audit.records,
      facts: recordsOf(walked),
      sent,
      read,
      loneRefs: refs.lone,
      weeklyAt,
      sessionAt: starts ? now : store.sessionAt,
    };
    await ctx.use(ports.store.write(next));
    if (starts) {
      const hits = await ctx.use(withCauses(ports, found.hits));
      return inputOf({ ...found, hits }, board.issues, now);
    }
    const quiet = {
      walked,
      seen,
      waiting: waits ? countOf(fresh) : undefined,
    };
    return {
      kind: 'done',
      summary: summaryOf(quiet, closedOf(board.pulls, board.issues)) + recordSummary(audit),
    };
  });
}

export const healJob: JobPlugin = Object.freeze({
  name: 'heal',
  fallbackMinutes: 60,
  model: Object.freeze({ phrase: 'heal the process' }),
  prepare: healPass,
  optionProblems,
});
