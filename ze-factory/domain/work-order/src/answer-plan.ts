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
