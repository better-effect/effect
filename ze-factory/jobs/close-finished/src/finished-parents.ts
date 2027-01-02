import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobPassPorts, JobPass } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { ParentIssue, SubIssue } from '@better-effect/zf-ports';
import { isBlocked, isClaimed, OWNER_LABEL } from './close-events.ts';
import type { Board } from './close-events.ts';
import { checklistOf } from './checklist.ts';
import { openPartOf } from './epic-part.ts';
import { quoted } from './event-checks.ts';
import { holdOf } from './person-text.ts';
import { closeWithEvidence } from './close-issue.ts';
import type { CloseEnd } from './close-issue.ts';

const LAST_CLOSE_REST_MS = 48 * 60 * 60 * 1000;
const TRACKER_LIMIT = 100;
export type ParentEnd =
  | CloseEnd
  | 'person'
  | 'below'
  | 'stage'
  | 'ordinary'
  | 'resting'
  | 'held'
  | 'failed';
export interface ParentResult {
  readonly number: number;
  readonly end: ParentEnd;
}
interface Context {
  readonly ports: JobPassPorts;
  readonly pass: JobPass;
  readonly parent: ParentIssue;
}

function notice(
  { ports, pass, parent }: Context,
  end: 'stage' | 'person' | 'below',
  message: string,
  lines: readonly string[],
): Op<ParentEnd, TrackerError> {
  return op<{ errors: TrackerError }>('finished-parent-note')(async (ctx) => {
    if (pass.mayGoOn())
      await ctx.use(
        sayOnce(ports, {
          item: parent.number,
          firstLine: `All ${String(parent.subIssues)} sub-issues of this ${message}`,
          lines,
        }),
      );
    return end;
  });
}

function otherParent(context: Context): Op<ParentEnd, TrackerError> {
  return op<{ errors: TrackerError }>('other-parent')(async (ctx): Promise<ParentEnd> => {
    if (!context.parent.labels.some((label) => label.startsWith('stage:'))) return 'ordinary';
    return ctx.use(
      notice(
        context,
        'stage',
        'issue are closed, and it still has a stage. The job close-finished leaves it open.',
        [],
      ),
    );
  });
}

function checklistDone(
  { ports, parent, pass }: Context,
  rows: readonly SubIssue[],
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('epic-checklist')(async (ctx) => {
    const local = new Set(rows.filter((r) => r.repository === undefined).map((r) => r.number));
    const others = new Set<number>();
    for (const item of checklistOf(parent.body, true)) {
      if (item.issues.length === 0 && !item.ticked) return false;
      if (item.issues.some((n) => local.has(n))) continue;
      for (const n of item.issues) others.add(n);
    }
    for (const n of others) {
      if (!Number.isSafeInteger(n) || !pass.mayGoOn()) return false;
      if ((await ctx.use(ports.tracker.issue(n))).state !== 'closed') return false;
    }
    return true;
  });
}

function nameOf(row: SubIssue): string {
  return `${row.repository ?? ''}#${String(row.number)}`;
}

function report(
  context: Context,
  line: string | undefined,
  below: readonly SubIssue[],
): Op<ParentEnd, TrackerError> {
  const reason = line === undefined ? ', and open issues stand below them' : '';
  const details =
    line === undefined
      ? `Below: ${below.map((row) => `${nameOf(row)} (${String(row.openBelow)})`).join(', ')}`
      : `Open: ${quoted(line)}`;
  return notice(
    context,
    line === undefined ? 'below' : 'person',
    `epic are closed${reason}. The job close-finished leaves it open for a person.`,
    [details],
  );
}

function childHold(rows: readonly SubIssue[], count: number, now: number): ParentEnd | undefined {
  if (rows.length !== count || new Set(rows.map(nameOf)).size !== count) return 'changed';
  if (rows.some((row) => row.open || row.reason === undefined)) return 'held';
  if (rows.some((row) => !(Date.parse(row.closedAt ?? '') <= now - LAST_CLOSE_REST_MS)))
    return 'resting';
  return undefined;
}

function confirmCompletion(context: Context, rows: readonly SubIssue[]): Op<boolean, TrackerError> {
  const { parent, ports, pass } = context;
  const roster = new Map(rows.map((row) => [nameOf(row), row.reason]));
  return op<{ errors: TrackerError }>('confirm-completion')(async (ctx) => {
    const fresh = await ctx.use(ports.tracker.subIssues(parent.number));
    if (childHold(fresh, parent.subIssues, ports.clock.now()) !== undefined) return false;
    if (fresh.some((row) => (row.openBelow ?? 0) > 0 || roster.get(nameOf(row)) !== row.reason))
      return false;
    if (!(await ctx.use(checklistDone(context, fresh)))) return false;
    const blockers = await ctx.use(ports.tracker.dependencies(parent.number));
    return pass.mayGoOn() && !blockers.some((blocker) => blocker.open);
  });
}

function epic(context: Context): Op<ParentEnd, TrackerError> {
  return op<{ errors: TrackerError }>('finished-epic')(async (ctx): Promise<ParentEnd> => {
    const { ports, parent, pass } = context;
    const { tracker } = ports;
    if (holdOf(await ctx.use(tracker.comments(parent.number))) !== undefined) return 'person';
    const rows = await ctx.use(tracker.subIssues(parent.number));
    const hold = childHold(rows, parent.subIssues, ports.clock.now());
    if (hold !== undefined) return hold;
    const line = openPartOf(parent);
    if (line !== undefined) return ctx.use(report(context, line, []));
    if (!(await ctx.use(checklistDone(context, rows)))) return 'held';
    const below = rows.filter((row) => (row.openBelow ?? 0) > 0);
    if (below.length > 0) return ctx.use(report(context, undefined, below));
    if (!pass.mayGoOn()) return 'held';
    return ctx.use(
      closeWithEvidence(ports, {
        ...parent,
        word: 'Finished',
        confirm: confirmCompletion(context, rows),
        reason: 'completed',
        said: `all ${String(parent.subIssues)} sub-issues of this epic are closed.`,
        lines: rows.map((row) => `- ${nameOf(row)} (${row.reason ?? ''})`),
      }),
    );
  });
}

function held(parent: ParentIssue, board: Board): boolean {
  const shown = board.issues.find((i) => i.number === parent.number);
  const { labels, subIssues } = parent;
  return (
    !shown ||
    isBlocked({ labels, blockedBy: shown.blockedBy }) ||
    isClaimed(board, parent.number) ||
    labels.includes(OWNER_LABEL) ||
    labels.some((l) => l.startsWith('epic:')) ||
    subIssues < 1 ||
    subIssues >= TRACKER_LIMIT
  );
}
export function closeParents(
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
): Op<readonly ParentResult[] | undefined> {
  return op('finished-parents')(async (ctx) => {
    if (!pass.mayGoOn()) return [];
    const read = await ctx.use(attempt(ports.tracker.finishedParents()));
    if (read.kind !== 'ok') return undefined;
    const results: ParentResult[] = [];
    for (const parent of read.value) {
      if (!pass.mayGoOn()) break;
      const context = { ports, pass, parent };
      const { number, labels } = parent;
      if (labels.includes('epic') && held(parent, board)) {
        results.push({ number, end: 'held' });
        continue;
      }
      const result = await ctx.use(
        attempt(labels.includes('epic') ? epic(context) : otherParent(context)),
      );
      results.push({ number, end: result.kind === 'ok' ? result.value : 'failed' });
    }
    return results;
  });
}
