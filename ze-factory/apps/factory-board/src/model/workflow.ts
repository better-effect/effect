import type { History } from './history.ts';
import type { OrderEvidence } from './pick-order.ts';
import type { FactoryBoardState, PullRow } from './types.ts';
import type { Pick } from '@better-effect/tools-pick';

export interface WorkItem {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly blockedBy: number;
  readonly blocking: number;
  readonly priority?: string;
  readonly state?: string | undefined;
  readonly explanation?: string | undefined;
  readonly mentionsDebt?: boolean;
  readonly repair?: number | undefined;
  readonly conflict?: boolean;
  readonly checked?: boolean;
  readonly eligible?: readonly string[] | undefined;
  readonly baseRank?: number | undefined;
  readonly createdAt?: string;
  readonly held?: boolean;
  readonly skip?: string | undefined;
  readonly linkedPull?: number | undefined;
  readonly claimRef?: boolean;
}
export interface LocalTimer {
  readonly startId: string;
  readonly minutes: number;
  readonly startedAt: string;
}
export interface Catalog {
  readonly verified?: boolean;
  readonly poolSize?: number;
  readonly lateRound?: number;
  readonly at: number;
  readonly issues: readonly WorkItem[];
  readonly routes: Readonly<Record<string, readonly string[]>>;
  readonly order: readonly string[];
  readonly priorities: readonly string[];
}
export interface Queue {
  readonly evidence?: OrderEvidence;
  readonly at: number;
  readonly worker: string;
  readonly model: string;
  readonly items: readonly Pick[];
  readonly continuing?: readonly number[];
}
export interface Workspace {
  readonly localTimer?: LocalTimer;
  readonly history?: History;
  readonly historyError?: boolean;
  readonly catalog?: Catalog;
  readonly catalogError?: boolean;
}
import { workflow, kindMatch, parkedP3 } from '@better-effect/tools-pick/workflows';
import type { Flow, WorkKind } from '@better-effect/tools-pick/workflows';
export function stageOf(issue: WorkItem): string {
  const labels = issue.labels.filter((l) => l.startsWith('stage:'));
  if (labels.length > 1) return 'conflicting stages';
  return safeStage(labels[0]?.slice(6) ?? 'no stage');
}
function safeStage(stage: string): string {
  return Object.hasOwn(Object.prototype, stage) ? 'unknown stage' : stage;
}
export function priorityOf(item: WorkItem): string {
  return (item.priority ?? item.labels.find((l) => l.startsWith('priority:')))?.slice(9) ?? 'P2';
}
export interface WorkRow {
  readonly issue: WorkItem | undefined;
  readonly pulls: readonly PullRow[];
  readonly stage: string;
  readonly flow: Flow;
  readonly reasons: readonly string[];
}
function parkingReasons(issue: WorkItem | undefined): readonly string[] {
  return issue && (parkedP3(issue) || issue.skip === 'Parked P3') ? ['Parked P3'] : [];
}
function row(issue: WorkItem | undefined, pulls: readonly PullRow[]): WorkRow {
  const labels = issue?.labels ?? [];
  const stage = issue ? stageOf(issue) : safeStage(pulls[0]?.stage ?? 'no stage');
  return {
    issue,
    pulls,
    stage,
    flow: workflow(issue ? labels : [`stage:${stage}`]),
    reasons: [...reasonsOf(labels, pulls, stage, issue?.blockedBy ?? 0), ...parkingReasons(issue)],
  };
}
function routingReasons(stage: string, labels: readonly string[]): string[] {
  const reasons: string[] = [];
  if (stage === 'merge' && labels.includes('system-change')) reasons.push('Human merge');
  if (stage === 'approval') reasons.push('Human approval');
  return reasons;
}
function reasonsOf(
  labels: readonly string[],
  pulls: readonly PullRow[],
  stage: string,
  dependencies: number,
): string[] {
  const reasons = routingReasons(stage, labels);
  const marked = (label: string): boolean =>
    labels.includes(label) || pulls.some((p) => p.extra.includes(label));
  const blockedByDependency = dependencies > 0 && !['plan', 'red', 'green'].includes(stage);
  if (marked('wait:batch')) reasons.push('Waiting for batch');
  if (marked('wait:owner')) reasons.push('Needs answer');
  if (blockedByDependency || marked('blocked')) reasons.push('Dependency');
  if (pulls.some((p) => (p.failedChecks ?? 0) > 0)) reasons.push('Checks failed');
  if (stage === 'conflicting stages') reasons.push('Conflicting stages');
  return reasons;
}
export function workRows(state: FactoryBoardState, catalog?: Catalog): WorkRow[] {
  const grouped = new Map<number, PullRow[]>();
  for (const p of state.pulls)
    if (p.issue !== undefined) {
      const list = grouped.get(p.issue) ?? [];
      list.push(p);
      grouped.set(p.issue, list);
    }
  const rows = (catalog?.issues ?? []).map((issue) => {
    const pulls = grouped.get(issue.number) ?? [];
    grouped.delete(issue.number);
    return row(issue, pulls);
  });
  return [
    ...rows,
    ...[...grouped.values()].map((ps) => row(undefined, ps)),
    ...state.pulls.filter((p) => p.issue === undefined).map((p) => row(undefined, [p])),
  ];
}
export interface Pressure {
  readonly stage: string;
  readonly open: number;
  readonly blocked: number;
  readonly flow: Flow;
}
export function pressureOf(rows: readonly WorkRow[]): Pressure | undefined {
  const groups = new Map<string, Pressure>();
  for (const r of rows) {
    if (r.flow === 'Tracking' || r.stage === 'no stage') continue;
    const key = `${r.flow}:${r.stage}`;
    const old = groups.get(key);
    groups.set(key, {
      stage: r.stage,
      flow: r.flow,
      open: (old?.open ?? 0) + 1,
      blocked: (old?.blocked ?? 0) + Number(r.reasons.length > 0),
    });
  }
  return [...groups.values()].toSorted((a, b) => {
    if (a.blocked !== b.blocked) return b.blocked - a.blocked;
    if (a.open !== b.open) return b.open - a.open;
    return a.stage.localeCompare(b.stage);
  })[0];
}
export interface Profile {
  readonly id: string;
  readonly model: string;
}
export interface ReadWorkspace {
  readonly timer?: () => Promise<LocalTimer | undefined>;
  readonly history?: (number: number) => Promise<History | undefined>;
  readonly catalog: (
    verify: boolean,
    profiles?: readonly Profile[],
  ) => Promise<Catalog | undefined>;
  readonly queue: (worker: string, model: string, preview: boolean) => Promise<Queue | undefined>;
}

export function matchesKind(entry: WorkRow, kind: WorkKind): boolean {
  const title = entry.issue?.title ?? entry.pulls[0]?.title ?? '';
  const labels = entry.issue?.labels ?? [];
  return kindMatch(kind, title, labels, entry.issue?.mentionsDebt === true);
}
