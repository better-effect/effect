import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { BoardIssue } from '@better-effect/zf-model';
import { classifyFrom, isEventTitle, labelCatalog } from '@better-effect/zf-process-rules';
import type { LabelDefinition } from '@better-effect/zf-process-rules';
import { additionsOf } from './classification.ts';
import { digestOf } from './intake-memory.ts';
import { deferReasonOf, unstaged } from './intake-take.ts';

interface Classification {
  readonly issues: readonly BoardIssue[];
  readonly ambiguous: readonly BoardIssue[];
}

export interface IntakePolicy {
  readonly start: number;
  readonly catalog: readonly LabelDefinition[];
}

export function classificationOf(
  issue: BoardIssue,
  policy: IntakePolicy,
): readonly string[] | 'held' | 'ambiguous' {
  if (Date.parse(issue.createdAt) < policy.start) return [];
  if (
    !Number.isFinite(Date.parse(issue.createdAt)) ||
    policy.catalog.length === 0 ||
    !unstaged(issue.labels)
  )
    return 'held';
  if (
    isEventTitle(issue.title) ||
    issue.labels.some(
      (name) => name.startsWith('wait:') || (name.startsWith('kind:') && name !== 'kind:batch'),
    )
  )
    return 'held';
  if (deferReasonOf({ ...issue, labels: [...issue.labels, 'priority:P2'] }) !== undefined)
    return 'held';
  return additionsOf(policy.catalog, issue) ?? 'ambiguous';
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

export function readPolicy(ports: JobPassPorts): Op<IntakePolicy | undefined> {
  return op('triage-label-catalog')(async (ctx) => {
    const start = classifyFrom(ports.setup.options);
    if (start === undefined) return undefined;
    const file = ports.setup.config.labelsFile;
    const read =
      file === undefined
        ? undefined
        : await ctx.use(settle(ports.git.showFile('origin/main', file)));
    const catalog = labelCatalog(read?.kind === 'ok' ? (read.value ?? '') : '');
    if (catalog.length === 0)
      ports.log.event({ event: 'triage-label-catalog-missing', detail: {} });
    return { start, catalog };
  });
}

export function classifyIssues(
  ports: JobPassPorts,
  pool: readonly BoardIssue[],
  mayGoOn: () => boolean,
): Op<Classification> {
  return op('triage-classify')(async (ctx) => {
    const policy = await ctx.use(readPolicy(ports));
    if (policy === undefined) return { issues: pool, ambiguous: [] };
    const issues: BoardIssue[] = [];
    const ambiguous: BoardIssue[] = [];

    for (const issue of pool) {
      const additions = classificationOf(issue, policy);
      if (additions === 'held' || !mayGoOn()) continue;
      if (additions === 'ambiguous') {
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
