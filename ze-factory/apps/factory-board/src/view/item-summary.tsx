import { workflowOf, KINDS, workflow } from '@better-effect/tools-pick/workflows';
import { LEASE_MS } from '@better-effect/zf-model';
import { holderOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import type { ReactNode } from 'react';
import type { History, Moment, RecordItem } from '../model/history.ts';
import { matchesKind, stageOf } from '../model/workflow.ts';
import type { Flow } from '@better-effect/tools-pick/workflows';
import type { Catalog, WorkItem, Workspace } from '../model/workflow.ts';
import { nextStep } from './item-next.ts';
import { intake } from './item-outcomes.tsx';
import { relatedLink, stageName } from './item-parts.tsx';
import { trail } from './item-path.tsx';
import { forks, routeSteps, stageGuide, stepGuide } from './stages.tsx';
import { link, list, sinceAt } from './ui.tsx';

interface Standing {
  readonly entry: RecordItem;
  readonly issue: RecordItem | undefined;
  readonly pull: RecordItem | undefined;
  readonly source: RecordItem;
  readonly item: WorkItem;
  readonly report: WorkItem | undefined;
  readonly stage: string;
  readonly flow: Flow;
  readonly tracking: boolean;
  readonly open: boolean;
  readonly holder: ClaimMarker | undefined;
  readonly skip: string;
}

type Fact = readonly [applies: boolean, text: string];

function itemOf(source: RecordItem, report?: WorkItem): WorkItem {
  return {
    number: source.number,
    title: source.title,
    labels: source.labels,
    blocking: report?.blocking ?? 0,
    blockedBy: source.blockers.length,
  };
}

function holderAt(issue: RecordItem | undefined, now: number): ClaimMarker | undefined {
  const events = issue?.events ?? [];
  const markers = events.flatMap(({ marker }) => (marker ? [marker] : []));
  return holderOf(markers, now, LEASE_MS);
}

function bothOpen(entry: RecordItem, issue: RecordItem | undefined): boolean {
  return entry.state === 'OPEN' && issue?.state === 'OPEN';
}

function skipAt(stage: string, report: WorkItem | undefined): string {
  return report && stageOf(report) === stage ? (report.skip ?? '') : '';
}

function standingOf({ entry, linked }: History, ws: Workspace, now: number): Standing {
  const issue = entry.kind === 'Issue' ? entry : linked;
  const pull = entry.kind === 'PR' ? entry : linked;
  const source = issue ?? entry;
  const report = ws.catalog?.issues.find((candidate) => candidate.number === issue?.number);
  const item = itemOf(source, report);
  const stage = stageOf(item);
  const flow = workflow(source.labels);
  return {
    entry,
    issue,
    pull,
    source,
    item,
    report,
    stage,
    flow,
    tracking: flow === 'Tracking' || (source.total > 0 && stage === 'no stage'),
    open: entry.state === 'OPEN',
    holder: holderAt(issue, now),
    skip: bothOpen(entry, issue) ? skipAt(stage, report) : '',
  };
}

function tracksChildren({ entry, tracking }: Standing): boolean {
  return tracking && entry.kind === 'Issue';
}

function textsOf(facts: readonly Fact[]): readonly string[] {
  return facts.flatMap(([applies, text]) => (applies ? [text] : []));
}

function issueFacts(standing: Standing): readonly string[] {
  const { issue, source, stage, skip, tracking } = standing;
  const left = source.total - source.completed;
  const waits = issue?.blockers.length ?? 0;
  return textsOf([
    [skip !== '' && !tracking, `Picker · ${skip}`],
    [tracksChildren(standing) && left > 0, `${String(left)} unfinished child issues`],
    [issue?.labels.includes('wait:owner') === true, 'Waiting for an answer'],
    [issue?.labels.includes('wait:batch') === true, 'Waiting for batch'],
    [waits > 0, waits === 1 ? '1 open dependency' : `${String(waits)} open dependencies`],
    [stage === 'conflicting stages', stageName(stage)],
  ]);
}

function pullFacts({ pull }: Standing): readonly string[] {
  if (pull?.state !== 'OPEN') return [];
  const { checks, review } = pull;
  return textsOf([
    [pull.draft, 'Draft PR'],
    [pull.mergeable === 'CONFLICTING', 'Merge conflict'],
    [checks !== '' && checks !== 'SUCCESS', `Checks · ${checks}`],
    [review !== '' && review !== 'APPROVED', `Review · ${review.replaceAll('_', ' ')}`],
    [pull.mergeStatus === 'BLOCKED', 'GitHub blocks merging'],
  ]);
}

function whereOf(standing: Standing): string {
  const { entry, stage, open } = standing;
  if (!open) return entry.state;
  if (tracksChildren(standing)) return 'Tracking work';
  if (entry.kind !== 'PR' || stage !== 'no stage') return stageName(stage);
  if (entry.queued) return 'In merge queue';
  return entry.draft ? 'Draft' : 'Open PR';
}

function signalOf({ pull, stage }: Standing): string {
  if (stage === 'merge') return pull?.queued === true ? 'queued' : '';
  if (stage !== 'code-review' || pull?.state !== 'OPEN') return '';
  if (pull.mergeable === 'CONFLICTING') return 'code-conflict';
  if (['ERROR', 'FAILURE'].includes(pull.checks)) return 'code-failed-check';
  return pull.checks === 'PENDING' ? 'running' : '';
}

function stageCounts(catalog: Catalog, flow: Flow): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const item of catalog.issues) {
    if (workflow(item.labels) !== flow) continue;
    const stage = stageOf(item);
    counts[stage] = (counts[stage] ?? 0) + 1;
  }
  return counts;
}

function graphOf(standing: Standing, catalog: Catalog | undefined): ReactNode {
  const { source, stage, flow, holder } = standing;
  if (tracksChildren(standing)) return '';
  return forks(
    stage,
    flow,
    signalOf(standing),
    holder?.stage === stage ? (holder.step ?? '') : '',
    catalog ? stageCounts(catalog, flow) : undefined,
    { kind: workflowOf(source), detail: 'Overview' },
  );
}

function badgesOf({ entry, source, item, stage, flow }: Standing): readonly string[] {
  const row = { issue: item, pulls: [], flow, stage, reasons: [] };
  const kinds = KINDS.filter((kind) => matchesKind(row, kind));
  const badges = [entry.kind, entry.state, flow, ...kinds, ...source.labels, ...entry.labels];
  return [...new Set(badges)];
}

function childProgress({ total, completed }: RecordItem): ReactNode {
  if (total === 0) return '';
  return (
    <>
      <p>
        <b>
          {String(completed)} of {String(total)} child issues closed
        </b>
      </p>
      <progress value={String(completed)} max={String(total)}></progress>
    </>
  );
}

function pullLine(pull: RecordItem | undefined): ReactNode {
  if (!pull) return '';
  const checks = pull.checks === '' ? '' : ` · Checks ${pull.checks}`;
  const review = pull.review === '' ? '' : ` · ${pull.review.replaceAll('_', ' ')}`;
  return (
    <p>
      PR #{String(pull.number)} · {pull.state}
      {pull.queued ? ' · Queued' : ''}
      {checks}
      {review}
    </p>
  );
}

function factList(facts: readonly string[], open: boolean): ReactNode {
  if (facts.length > 0) return list(facts.map((fact) => <p className="danger">{fact}</p>));
  return open ? 'No blocker reported in the available data.' : 'Finished or closed.';
}

function readNote(standing: Standing, readAt: number, ws: Workspace, now: number): ReactNode {
  const shortlisted = standing.open && standing.report?.checked === true;
  return (
    <p className="meta">
      History read {sinceAt(readAt, now)} ago ·{' '}
      {ws.catalog ? (
        <>
          {'Picker snapshot '}
          {sinceAt(ws.catalog.at, now)}
          {' ago'}
        </>
      ) : (
        'Picker report unavailable'
      )}
      {shortlisted ? ' · On the picker shortlist' : ''}
    </p>
  );
}

function outlook(
  standing: Standing,
  catalog: Catalog | undefined,
  where: string,
  nextText: string,
  blocked: boolean,
): ReactNode {
  const { entry, source, stage, flow, tracking } = standing;
  const graph = graphOf(standing, catalog);
  return (
    <>
      <h3>What can happen next</h3>
      {blocked ? (
        <p className="meta">
          These branches describe the workflow. A blocker can prevent the next step from starting.
        </p>
      ) : (
        ''
      )}
      {graph === '' ? (
        intake(entry, source, tracking, where, nextText)
      ) : (
        <>
          {graph}
          {stageGuide(stage, flow)}
          {stepGuide(routeSteps(stage), false)}
        </>
      )}
    </>
  );
}

export function summary(
  history: History,
  ws: Workspace,
  now: number,
  events: readonly Moment[],
  selected: number,
): ReactNode {
  const { entry, linked } = history;
  const standing = standingOf(history, ws, now);
  const { pull, open, holder } = standing;
  const facts = open ? [...issueFacts(standing), ...pullFacts(standing)] : [];
  const where = whereOf(standing);
  const nextText = nextStep({ ...standing, claim: holder?.worker });
  return (
    <section className="box record">
      <div className="bar">
        <h2>
          #{String(entry.number)} · {entry.title}
        </h2>
        {link(entry.url, 'GitHub ↗')}
      </div>
      <div className="tags">{list(badgesOf(standing).map((label) => <span>{label}</span>))}</div>
      {linked ? (
        <p>
          Linked {linked.kind} · {relatedLink(linked)}
        </p>
      ) : (
        ''
      )}
      {childProgress(standing.source)}
      {trail(events, entry.number, where, selected, open)}
      <div className="record-status">
        <div>
          <small>Where it is</small>
          <b>{where}</b>
          {holder ? `${holder.worker} · ${holder.step ?? 'Working'}` : ''}
          {pullLine(pull)}
        </div>
        <div>
          <small>What might hold it up</small>
          {factList(facts, open)}
        </div>
        <div>
          <small>Likely next step</small>
          {nextText}
        </div>
      </div>
      {readNote(standing, history.at, ws, now)}
      {open ? outlook(standing, ws.catalog, where, nextText, facts.length > 0) : ''}
    </section>
  );
}
