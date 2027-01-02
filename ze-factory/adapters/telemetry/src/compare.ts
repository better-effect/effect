import { isTaskPage } from '@better-effect/tools-process-docs';
import type { ProcessDocs, ProcessPlaces } from '@better-effect/tools-process-docs';
import { expectedPath } from './expected-path.ts';
import type { ExpectedPath } from './expected-path.ts';
import type {
  BranchDeviation,
  OrderDeviation,
  ProcessFileRead,
  ReadComparison,
  SessionTelemetry,
} from './model.ts';

interface Walk {
  readonly expected: ExpectedPath;
  readonly reads: readonly ProcessFileRead[];
  readonly read: ReadonlySet<string>;
  readonly reached: Map<string, boolean>;
  readonly walked: Set<string>;
  readonly skipped: string[];
  readonly twoBranches: BranchDeviation[];
  readonly outOfOrder: OrderDeviation[];
}

export function entryTaskOf(
  reads: readonly ProcessFileRead[],
  places: ProcessPlaces,
): string | undefined {
  const start = reads.findIndex((read) => read.path === places.entry);
  return reads.slice(Math.max(start, 0)).find((read) => isTaskPage(read.path, places))?.path;
}

function childrenOf(walk: Walk, file: string): readonly string[] {
  return walk.expected.nodes.get(file)?.children ?? [];
}

function isReached(walk: Walk, file: string): boolean {
  const known = walk.reached.get(file);
  if (known !== undefined) return known;
  walk.reached.set(file, false);
  const reached =
    walk.read.has(file) || childrenOf(walk, file).some((child) => isReached(walk, child));
  walk.reached.set(file, reached);
  return reached;
}

function firstReadOf(reads: readonly ProcessFileRead[], file: string): number | undefined {
  const index = reads.findIndex((read) => read.path === file);
  return index === -1 || reads[index]?.how !== 'read' ? undefined : index;
}

function orderOf(
  files: readonly string[],
  reads: readonly ProcessFileRead[],
): readonly OrderDeviation[] {
  const found: OrderDeviation[] = [];
  let latest: { readonly file: string; readonly at: number } | undefined;
  for (const file of files) {
    const at = firstReadOf(reads, file);
    if (at === undefined) continue;
    if (latest !== undefined && at < latest.at) found.push({ file, before: latest.file });
    else latest = { file, at };
  }
  return found;
}

function segmentsOf(
  route: string,
  reads: readonly ProcessFileRead[],
): readonly (readonly ProcessFileRead[])[] {
  const starts = reads.flatMap((read, index) => (read.path === route ? [index] : []));
  if (starts.length === 0) return [reads];
  return starts.map((start, index) => reads.slice(start, starts[index + 1]));
}

function descendantsOf(walk: Walk, file: string): ReadonlySet<string> {
  const found = new Set<string>();
  const queue = [...childrenOf(walk, file)];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (found.has(next)) continue;
    found.add(next);
    queue.push(...childrenOf(walk, next));
  }
  return found;
}

function isTaskStep(walk: Walk, file: string): boolean {
  return [...walk.expected.nodes.values()].some(
    (node) => node.kind === 'task' && node.children.includes(file),
  );
}

function ownBranches(walk: Walk, taken: readonly string[]): readonly string[] {
  return taken.filter(
    (branch) =>
      !isTaskStep(walk, branch) &&
      !taken.some((other) => other !== branch && descendantsOf(walk, other).has(branch)),
  );
}

function walkRoute(walk: Walk, route: string): void {
  const branches = childrenOf(walk, route);
  const most = segmentsOf(route, walk.reads)
    .map((segment) =>
      ownBranches(
        walk,
        branches.filter((branch) => segment.some((read) => read.path === branch)),
      ),
    )
    .toSorted((first, second) => second.length - first.length)[0];
  if (most !== undefined && most.length > 1) walk.twoBranches.push({ route, branches: most });
}

function walkSteps(walk: Walk, task: string): void {
  const steps = childrenOf(walk, task);
  const last = steps.findLastIndex((step) => isReached(walk, step));
  for (const step of steps.slice(0, last + 1)) {
    if (walk.read.has(step)) walkFile(walk, step);
    else walk.skipped.push(step);
  }
  walk.outOfOrder.push(...orderOf(steps, walk.reads));
}

function walkFile(walk: Walk, file: string): void {
  if (walk.walked.has(file)) return;
  walk.walked.add(file);
  const kind = walk.expected.nodes.get(file)?.kind;
  if (kind === 'task') {
    walkSteps(walk, file);
    return;
  }
  if (kind === 'route') walkRoute(walk, file);
  for (const child of childrenOf(walk, file)) {
    if (walk.read.has(child)) walkFile(walk, child);
  }
}

function reachedSteps(walk: Walk): number {
  return childrenOf(walk, walk.expected.entry).findLastIndex((step) => isReached(walk, step)) + 1;
}

function noEntry(
  docs: ProcessDocs,
  task: string | undefined,
  agentsRead: boolean,
  read: readonly string[],
): ReadComparison {
  return {
    entry: undefined,
    agentsRead,
    steps: 0,
    reachedSteps: 0,
    skipped: [],
    twoBranches: [],
    offPath: task === undefined ? [] : read.filter((file) => !docs.has(file)),
    outOfOrder: [],
  };
}

export function compareReads(
  docs: ProcessDocs,
  reads: readonly ProcessFileRead[],
  places: ProcessPlaces,
): ReadComparison {
  const agentsRead = reads.some((read) => read.path === places.entry);
  const task = entryTaskOf(reads, places);
  const expected = task === undefined ? undefined : expectedPath(docs, task, places);
  const read = [...new Set(reads.map((entry) => entry.path))];
  if (expected === undefined) return noEntry(docs, task, agentsRead, read);
  const walk: Walk = {
    expected,
    reads,
    read: new Set(read),
    reached: new Map(),
    walked: new Set(),
    skipped: [],
    twoBranches: [],
    outOfOrder: [],
  };
  walkFile(walk, expected.entry);
  return {
    entry: expected.entry,
    agentsRead,
    steps: childrenOf(walk, expected.entry).length,
    reachedSteps: reachedSteps(walk),
    skipped: [...new Set(walk.skipped)],
    twoBranches: walk.twoBranches,
    offPath: read.filter((file) => !expected.allowed.has(file)),
    outOfOrder: walk.outOfOrder,
  };
}

export function hasDeviation(comparison: ReadComparison): boolean {
  return (
    comparison.skipped.length > 0 ||
    comparison.twoBranches.length > 0 ||
    comparison.offPath.length > 0 ||
    comparison.outOfOrder.length > 0
  );
}

export function withComparison(
  docs: ProcessDocs,
  sessions: readonly SessionTelemetry[],
  places: ProcessPlaces,
): readonly SessionTelemetry[] {
  return sessions.map((session) => ({
    ...session,
    compare: compareReads(docs, session.reads, places),
  }));
}

export interface FileCount {
  readonly file: string;
  readonly skipped: number;
  readonly offPath: number;
}

export function fileCounts(sessions: readonly SessionTelemetry[]): readonly FileCount[] {
  const counts = new Map<string, { skipped: number; offPath: number }>();
  const at = (file: string): { skipped: number; offPath: number } => {
    const count = counts.get(file) ?? { skipped: 0, offPath: 0 };
    counts.set(file, count);
    return count;
  };
  for (const session of sessions) {
    for (const file of session.compare?.skipped ?? []) at(file).skipped += 1;
    for (const file of session.compare?.offPath ?? []) at(file).offPath += 1;
  }
  return [...counts]
    .map(([file, count]) => ({ file, ...count }))
    .toSorted((first, second) => {
      const byCount = second.skipped + second.offPath - (first.skipped + first.offPath);
      return byCount === 0 ? first.file.localeCompare(second.file) : byCount;
    });
}
