import type { WorkOrder } from '@better-effect/zf-model';
import { MEASURE_BASE } from './measure-kit.ts';
import { askedOf } from './request-kinds.ts';
import type { InputRequest } from './request-kinds.ts';
import { isRunRequest } from './run-requests.ts';

export const ANSWER_CONCURRENCY = 4;

export interface Slot {
  readonly round: number;
  readonly ordinal: number;
}

export interface Planned {
  readonly request: InputRequest;
  readonly slot: Slot;
  readonly asked: string;
}

export function isSerialRequest(request: InputRequest): boolean {
  return request.kind === 'scratch-worktree' || isRunRequest(request);
}

export function plannedOf(requests: readonly InputRequest[], round: number): readonly Planned[] {
  let searches = 0;
  let runs = 0;
  return requests.map((request) => {
    if (request.kind === 'search') searches += 1;
    if (isRunRequest(request)) runs += 1;
    return {
      request,
      slot: { round, ordinal: request.kind === 'search' ? searches : runs },
      asked: askedOf(request),
    };
  });
}

export function mergedInOrder<A>(
  planned: readonly Planned[],
  parts: { readonly reads: readonly A[]; readonly serial: readonly A[] },
): readonly A[] {
  const reads = [...parts.reads];
  const serial = [...parts.serial];
  return planned.flatMap((item) => {
    const next = isSerialRequest(item.request) ? serial.shift() : reads.shift();
    return next === undefined ? [] : [next];
  });
}

const ORDER_TREE = 'order';
const SHA_WORD = 7;

type OrderPlace = Pick<WorkOrder, 'worktree' | 'pull'>;
type RunAsk = Extract<InputRequest, { kind: 'run-tests' | 'run-target' }>;

function atOf(request: RunAsk): string | undefined {
  return request.kind === 'run-tests' ? request.at : undefined;
}

function mayUseOrderTree(order: OrderPlace, request: RunAsk): boolean {
  if (order.worktree === null) return false;
  if (atOf(request) !== undefined) return true;
  return request.base === undefined && request.patch === undefined;
}

function scratchKeyOf(order: OrderPlace, request: RunAsk): string {
  const at = atOf(request);
  if (at !== undefined) return `at ${at.slice(0, SHA_WORD)}`;
  const base = request.base ?? (order.pull === null ? MEASURE_BASE : 'issue-branch');
  const builds = request.kind === 'run-target' && request.patch !== undefined;
  return builds && base === MEASURE_BASE ? `patched ${base}` : `scratch ${base}`;
}

export function treeKeyOf(order: OrderPlace, request: InputRequest): string {
  if (request.kind === 'scratch-worktree') return `scratch ${request.base}`;
  if (!isRunRequest(request) || mayUseOrderTree(order, request)) return ORDER_TREE;
  return scratchKeyOf(order, request);
}

export function treeGroupsOf(
  order: OrderPlace,
  items: readonly Planned[],
): readonly (readonly Planned[])[] {
  return [...Map.groupBy(items, ({ request }) => treeKeyOf(order, request)).values()];
}
