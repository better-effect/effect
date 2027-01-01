import { fieldsOf } from '@better-effect/zf-model';
import {
  closedIssueOf,
  filingTargets,
  threadFindings,
  visibleFindingLines,
} from '@better-effect/zf-process-rules';
import type { Finding } from '@better-effect/zf-process-rules';
import { DAY_MS } from '../config.ts';
import { firstDiff, groupOf, timeOf, countsOf } from './order.ts';
import type { BoardInput, BoardComment, Flow, RunRow } from './types.ts';

interface Verdict {
  readonly sha: string | undefined;
  readonly issue: number;
  readonly stage: string;
  readonly round: number;
  readonly at: number;
  readonly approved: boolean;
}
interface Cohort {
  readonly stage: string;
  readonly revision: string;
  readonly first: number;
  readonly firstSeen: number;
  readonly approved: number;
  readonly rounds: number;
  readonly minutes: number;
  readonly timed: number;
  readonly incomplete: number;
}
export interface ReviewAnalytics {
  readonly flow: Flow | undefined;
  readonly hourly: readonly { readonly approved: number; readonly requested: number }[];
  readonly cohorts: readonly Cohort[];
  readonly truncated: boolean;
  readonly reports: readonly (BoardComment & { readonly evidence: string })[];
  readonly findings: readonly Finding[];
  readonly causes: readonly (readonly [string, number])[];
  readonly gaps: number;
  readonly tokens: number;
  readonly metered: number;
  readonly filings: number;
  readonly completedWithTrace: number;
  readonly regressions: readonly BoardComment[];
}

const READY: ReadonlyMap<string, string> = new Map([
  ['plan-review', 'PLAN READY'],
  ['red-review', 'RED READY'],
  ['code-review', 'GREEN READY'],
]);
function verdict(c: BoardComment, issue: number): Verdict[] {
  const [line, roundLine, meta] = c.body.split(/\r?\n/u);
  if (!/^VERDICT: (APPROVED|CHANGES_REQUESTED)$/u.test(String(line))) return [];
  const round = Number(/^ROUND: ([1-9]\d*)$/u.exec(roundLine ?? '')?.[1]);
  const fields = fieldsOf((meta ?? '').split(/\s+/u));
  const stage = fields.get('stage');
  if (
    stage === undefined ||
    !READY.has(stage) ||
    !fields.has('reviewer') ||
    !Number.isSafeInteger(round)
  )
    return [];
  return [
    {
      sha: stage === 'plan-review' ? undefined : fields.get('sha'),
      issue,
      stage,
      round,
      at: timeOf(c.createdAt),
      approved: line === 'VERDICT: APPROVED',
    },
  ];
}
function authorOf(first: Verdict, notes: readonly BoardComment[]) {
  const candidates = notes.filter(
    (c) =>
      c.body.startsWith(`${READY.get(first.stage) ?? ''} round=1 `) &&
      timeOf(c.createdAt) <= first.at,
  );
  const matchesHead =
    first.round === 1 && first.sha !== undefined
      ? candidates.filter(
          (c) => fieldsOf((c.body.split('\n')[0] ?? '').split(/\s+/u)).get('sha') === first.sha,
        )
      : candidates;
  const ready = matchesHead.length === 1 ? matchesHead[0] : undefined;
  const revisions = visibleFindingLines(ready?.body ?? '').filter((l) =>
    /^Author prompt: ([a-f0-9]{64}|base)$/u.test(l),
  );
  const revision = revisions.length === 1 ? revisions[0]?.slice(15) : undefined;
  return { ready, revision: revision ?? 'unknown' };
}
function cohort(group: readonly Verdict[], notes: readonly BoardComment[]): Cohort[] {
  const first = group[0];
  if (!first) return [];
  const { revision, ready } = authorOf(first, notes);
  const end = group.find((v) => v.approved);
  const start = ready ? timeOf(ready.createdAt) : undefined;
  const elapsed = end && start !== undefined ? end.at - start : undefined;
  return [
    {
      stage: first.stage,
      revision,
      first: Number(first.round === 1 && first.approved),
      firstSeen: Number(first.round === 1),
      approved: Number(end !== undefined),
      rounds: end?.round ?? 0,
      minutes: elapsed === undefined ? 0 : elapsed / 60000,
      timed: Number(elapsed !== undefined),
      incomplete: Number(first.round !== 1),
    },
  ];
}
function aggregate(rows: readonly Cohort[]): Cohort[] {
  const results = new Map<string, Cohort>();
  for (const row of rows) {
    const key = row.stage + row.revision;
    const prior = results.get(key);
    if (prior === undefined) results.set(key, row);
    else
      results.set(key, {
        ...row,
        first: row.first + prior.first,
        firstSeen: row.firstSeen + prior.firstSeen,
        approved: row.approved + prior.approved,
        rounds: row.rounds + prior.rounds,
        minutes: row.minutes + prior.minutes,
        timed: row.timed + prior.timed,
        incomplete: row.incomplete + prior.incomplete,
      });
  }
  return [...results.values()];
}
function outcomes(flow: Flow | undefined, runs: readonly RunRow[], notes: readonly BoardComment[]) {
  let tokens = 0;
  let metered = 0;
  let completedWithTrace = 0;
  const completed = new Set(flow?.completed);
  const sources = new Map(notes.map((c) => [c.url, c.issue]));
  const tracesByIssue = groupOf(
    runs.flatMap((r) => r.traces),
    (t) => String(sources.get(t.url)),
  );
  for (const issue of completed) {
    const traces = tracesByIssue.get(String(issue)) ?? [];
    if (traces.length === 0) continue;
    completedWithTrace++;
    if (traces.some((t) => t.tokens === 'unknown')) continue;
    tokens += traces.reduce((sum, t) => sum + Number(t.tokens), 0);
    metered++;
  }
  const filed = new Set(
    notes
      .filter((c) => completed.has(c.issue))
      .flatMap((c) => filingTargets(c.body.split('\n')[0] ?? '', c.issue)),
  );
  return { tokens, metered, completedWithTrace, filings: filed.size };
}
function readySources(notes: readonly BoardComment[]) {
  const sources = new Map<string, Set<number>>();
  for (const note of notes) {
    if (note.url.includes('/pull/')) continue;
    const match = /^(RED|GREEN) READY round=[1-9]\d* [^\n]*?\bsha=([a-f0-9]{40})(?:\s|$)/u.exec(
      note.body,
    );
    const sha = match?.[2];
    if (sha === undefined) continue;
    const ids = sources.get(sha) ?? new Set<number>();
    ids.add(note.issue);
    sources.set(sha, ids);
  }
  return sources;
}

function matches(sources: ReadonlyMap<string, Set<number>>, sha: string | undefined) {
  return sources.get(sha ?? '') ?? [];
}

function sourceNotes(notes: readonly BoardComment[]): Map<number, number> {
  const sources = readySources(notes);
  const links = new Map<number, number>();
  for (const [pull, reviews] of groupOf(
    notes.filter((c) => c.url.includes('/pull/') && verdict(c, c.issue).length > 0),
    (c) => String(c.issue),
  )) {
    const ids = new Set<number>();
    for (const note of reviews) {
      const source = Number(
        visibleFindingLines(note.body)
          .find((l) => /^Review source: #[1-9]\d*$/u.test(l))
          ?.slice(16),
      );
      if (Number.isSafeInteger(source)) ids.add(source);
      const sha = fieldsOf((note.body.split('\n')[2] ?? '').split(/\s+/u)).get('sha');
      for (const id of matches(sources, sha)) ids.add(id);
    }
    const [target] = ids;
    if (target !== undefined) links.set(Number(pull), ids.size === 1 ? target : Number(pull));
  }
  return links;
}

function trend(notes: readonly BoardComment[], now: number) {
  const hours = Array.from({ length: 24 }, () => ({ approved: 0, requested: 0 }));
  for (const note of notes) {
    const [result] = verdict(note, note.issue);
    if (!result) continue;
    const hour = hours[Math.min(23, Math.floor((result.at - now + DAY_MS) / (DAY_MS / 24)))];
    if (hour) hour[result.approved ? 'approved' : 'requested']++;
  }
  return hours;
}

function linkedIssues(input: BoardInput, notes: readonly BoardComment[]): Map<number, number> {
  const links = sourceNotes(notes);
  for (const p of input.pulls) {
    const targets = new Set([
      links.get(p.number),
      closedIssueOf(p.body),
      ...p.closing.map((t) => t.number),
    ]);
    targets.delete(undefined);
    const [target] = targets;
    if (targets.size === 1 && target !== undefined) links.set(p.number, target);
    else links.delete(p.number);
  }
  return links;
}

export function reviewAnalytics(input: BoardInput, runs: readonly RunRow[]): ReviewAnalytics {
  const notes = input.comments
    .filter(
      (c) =>
        c.trusted === true &&
        timeOf(c.createdAt) >= input.now - DAY_MS &&
        timeOf(c.createdAt) <= input.now,
    )
    .toSorted((a, b) => firstDiff(timeOf(a.createdAt) - timeOf(b.createdAt), a.id - b.id));
  const links = linkedIssues(input, notes);
  const groups = groupOf(notes, (c) => String(links.get(c.issue) ?? c.issue));
  const findings: Finding[] = [];
  const cohorts: Cohort[] = [];
  let gaps = 0;
  for (const [id, comments] of groups) {
    const issue = Number(id);
    const trusted = comments.map((c) => ({ ...c, trusted: true }));
    const history = threadFindings(issue, {
      issueComments: trusted.filter((c) => c.issue === issue && !c.url.includes('/pull/')),
      pullComments: trusted.filter((c) => c.url.includes('/pull/')),
    });
    findings.push(...history.records);
    gaps += history.gaps.length;
    const reviews = comments.flatMap((c) => verdict(c, issue));
    for (const stage of groupOf(reviews, (r) => r.stage).values())
      cohorts.push(...cohort(stage, comments));
  }
  const reports = notes.flatMap((c) => {
    if (!/^LEARNING REPORT [a-f0-9]{64}\r?\n/u.test(c.body)) return [];
    const evidence = visibleFindingLines(c.body).find((l) => /^(?:Evidence|Excluded): \S/u.test(l));
    return evidence === undefined ? [] : [{ ...c, evidence }];
  });
  const causes = countsOf(
    reports.flatMap((c) =>
      visibleFindingLines(c.body)
        .filter((l) => l.startsWith('Cause: '))
        .map((l) => l.slice(7)),
    ),
  );
  const regressionIssues = new Map<string, BoardComment>();
  for (const report of reports) {
    for (const line of visibleFindingLines(report.body)) {
      const target = /^Post-merge regression: #([1-9]\d*) \S/u.exec(line)?.[1];
      if (target !== undefined) regressionIssues.set(target, report);
    }
  }
  const regressions = [...regressionIssues.values()];
  return {
    truncated: input.truncated === true,
    flow: input.flow,
    hourly: trend(notes, input.now),
    findings,
    gaps,
    cohorts: aggregate(cohorts),
    reports,
    causes,
    regressions,
    ...outcomes(
      input.flow,
      runs,
      notes.map((c) => ({ ...c, issue: links.get(c.issue) ?? c.issue })),
    ),
  };
}
