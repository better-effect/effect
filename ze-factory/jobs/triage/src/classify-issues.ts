import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { BoardIssue } from '@better-effect/zf-model';
import { classifyFrom, isEventTitle, labelCatalog } from '@better-effect/zf-process-rules';
import { additionsOf } from './classification.ts';
import { digestOf } from './intake-memory.ts';
import { deferReasonOf, unstaged } from './intake-take.ts';

interface Classification {
  readonly issues: readonly BoardIssue[];
  readonly ambiguous: readonly BoardIssue[];
}

function actionable(issue: BoardIssue, start: number): boolean {
  if (
    !(Date.parse(issue.createdAt) >= start) ||
    !unstaged(issue.labels) ||
    issue.labels.includes('wait:batch')
  )
    return false;
  if (isEventTitle(issue.title) || issue.labels.some((name) => name.startsWith('kind:')))
    return false;
  const reason = deferReasonOf({ ...issue, labels: [...issue.labels, 'priority:P2'] });
  return reason === undefined;
}

function applyLabels(
  ports: JobPassPorts,
  issue: BoardIssue,
  labels: readonly string[],
  mayGoOn: () => boolean,
): Op<BoardIssue | undefined> {
  return op('triage-apply-labels')(async (ctx) => {
    const expected = { ...issue, labels: [...issue.labels] };
    for (const label of labels) {
      const fresh = await ctx.use(settle(ports.tracker.issue(issue.number)));
      if (
        fresh.kind !== 'ok' ||
        fresh.value.state !== 'open' ||
        digestOf(fresh.value) !== digestOf(expected)
      )
        return undefined;
      if (!mayGoOn()) return undefined;
      const wrote = await ctx.use(settle(ports.tracker.addLabel(issue.number, label)));
      if (wrote.kind !== 'ok') return undefined;
      expected.labels.push(label);
    }
    const read = await ctx.use(settle(ports.tracker.issue(issue.number)));
    return read.kind === 'ok' &&
      read.value.state === 'open' &&
      digestOf(read.value) === digestOf(expected)
      ? expected
      : undefined;
  });
}

function failed(ports: JobPassPorts, number: number): void {
  ports.log.event({ event: 'triage-label-conflict', detail: { issue: number } });
}

function readCatalog(ports: JobPassPorts) {
  return op('triage-label-catalog')(async (ctx) => {
    const file = ports.setup.config.labelsFile;
    const read =
      file === undefined
        ? undefined
        : await ctx.use(settle(ports.git.showFile('origin/main', file)));
    const catalog = labelCatalog(read?.kind === 'ok' ? (read.value ?? '') : '');
    if (catalog.length === 0)
      ports.log.event({ event: 'triage-label-catalog-missing', detail: {} });
    return catalog;
  });
}

export function classifyIssues(
  ports: JobPassPorts,
  pool: readonly BoardIssue[],
  mayGoOn: () => boolean,
): Op<Classification> {
  return op('triage-classify')(async (ctx) => {
    const start = classifyFrom(ports.setup.options);
    if (start === undefined) return { issues: pool, ambiguous: [] };
    const catalog = await ctx.use(readCatalog(ports));
    const issues: BoardIssue[] = [];
    const ambiguous: BoardIssue[] = [];

    for (const issue of pool) {
      if (!actionable(issue, start)) {
        issues.push(issue);
        continue;
      }
      if (catalog.length === 0 || !mayGoOn()) continue;
      const additions = additionsOf(catalog, issue);
      if (additions === undefined) {
        ambiguous.push(issue);
        continue;
      }
      const current =
        additions.length === 0
          ? issue
          : await ctx.use(applyLabels(ports, issue, additions, mayGoOn));
      if (current === undefined) failed(ports, issue.number);
      else issues.push(current);
    }
    return { issues, ambiguous };
  });
}
