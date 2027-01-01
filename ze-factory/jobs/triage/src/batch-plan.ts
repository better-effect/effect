import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { BoardIssue, TrackerComment, TrackerError } from '@better-effect/zf-model';
import { itemMarkersOf } from '@better-effect/zf-process-rules';
import { memberOf, plannedLines, sizeLabel } from './batch-groups.ts';
import type { Estimate, Member } from './batch-groups.ts';
import type { BatchContext } from './batch-member.ts';
import { digestOf } from './intake-memory.ts';

function filesOf(body: string): string[] {
  const paths: string[] = [];
  let inHow = false;
  for (const line of body.split(/\r?\n/u)) {
    if (line.startsWith('## ')) inHow = /^## .*\bHow\b/u.test(line);
    if (!inHow || !line.startsWith('### ')) continue;
    const path = /^### (?:\d+[.)]\s+)?`?([\w@./-]+)`?(?:\s+\([^()]*\))?\s*$/u.exec(line)?.[1];
    if (path === undefined) return [];
    paths.push(path);
  }
  return paths;
}
export function approvedEstimate(
  body: string,
  comments: readonly TrackerComment[],
): Estimate | undefined {
  const relevant = itemMarkersOf({ issueComments: comments, pullComments: [] }).filter(
    (m) =>
      m.key === 'plan-ready' ||
      (m.fields.get('stage') === 'plan-review' && m.key.startsWith('verdict-')),
  );
  const verdict = relevant.at(-1);
  const ready = relevant.at(-2);
  if (verdict?.key !== 'verdict-approved' || ready?.key !== 'plan-ready') return undefined;
  const lines = plannedLines(ready.body);
  if (lines === undefined || plannedLines(body) !== lines) return undefined;
  return { lines, files: filesOf(body) };
}

function measure(context: BatchContext, issue: BoardIssue): Op<readonly Member[], TrackerError> {
  return op<{ errors: TrackerError }>('batch-size')(async (ctx) => {
    const { ports, pass } = context;
    const { tracker } = ports;
    const n = issue.number;
    const plan = await ctx.use(tracker.comments(n));
    const estimate = approvedEstimate(issue.body, plan);
    if (!estimate) return [];
    const size = sizeLabel(estimate.lines);
    const old = issue.labels.filter((l) => l.startsWith('size:'));
    if (old.length > 1) return [];
    const fresh = await ctx.use(tracker.issue(n));
    if (fresh.state !== 'open' || digestOf(fresh) !== digestOf(issue) || !pass.mayGoOn()) return [];
    if (old[0] === undefined) await ctx.use(tracker.addLabel(n, size));
    else if (old[0] !== size) await ctx.use(tracker.swapLabel(n, old[0], size));
    const labels = issue.labels.filter((l) => !l.startsWith('size:'));
    return memberOf({ ...issue, labels: [...labels, size] }, estimate);
  });
}

export function approvedMembers(
  context: BatchContext,
  issues: readonly BoardIssue[],
  from: number,
): Op<readonly Member[]> {
  return op('batch-approved')(async (ctx) => {
    const result: Member[] = [];
    for (const item of issues) {
      if (!context.pass.mayGoOn()) break;
      if (Date.parse(item.createdAt) < from || plannedLines(item.body) === undefined) continue;
      if (
        item.labels.some(
          (l) => l.startsWith('wait:') || (l.startsWith('kind:') && l !== 'kind:batch'),
        )
      )
        continue;
      if (!item.labels.some((l) => /^stage:(?:red|red-review|green|code-review|merge)$/u.test(l)))
        continue;
      const found = await ctx.use(settle(measure(context, item)));
      if (found.kind === 'ok') result.push(...found.value);
      else
        context.ports.log.event({ event: 'batch-measure-failed', detail: { issue: item.number } });
    }
    return result;
  });
}
