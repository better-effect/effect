import type { Board } from '@better-effect/tools-pick';
import { WAIT_LABEL } from '@better-effect/tools-pick/model';
import { HOUR_MS } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import { cooldownSkip, windowOf } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import type { Shared } from './candidate-walk.ts';
import { flowChainOf } from './flow-chain.ts';
import type { ChainRoot } from './flow-chain.ts';

export const OWNER_REPEAT_MS = 3_600_000;

export interface OwnerWait {
  readonly issue: number;
  readonly hours: number;
  readonly holds: number;
}

export interface OwnerWaits {
  readonly ownerCount: number;
  readonly owner: readonly OwnerWait[];
}

export interface OwnerWaitsMemory {
  said: { readonly at: number; readonly picture: string } | undefined;
}

export interface OwnerWaitsInput {
  readonly board: Pick<Board, 'issues'>;
  readonly roots: readonly ChainRoot[];
  readonly now: number;
  readonly shown: number;
}

function hoursSince(createdAt: string, now: number): number {
  const at = Date.parse(createdAt);
  return Number.isNaN(at) ? 0 : Math.max(0, Math.floor((now - at) / HOUR_MS));
}

function byHolds(left: OwnerWait, right: OwnerWait): number {
  if (left.holds !== right.holds) return right.holds - left.holds;
  return left.hours === right.hours ? left.issue - right.issue : right.hours - left.hours;
}

export function ownerWaitsOf(input: OwnerWaitsInput): OwnerWaits {
  const { board, roots, now, shown } = input;
  const holds = new Map(roots.map((root) => [root.issue, root.holds]));
  const waiting = board.issues
    .filter((issue) => issue.labels.includes(WAIT_LABEL))
    .map((issue) => ({
      issue: issue.number,
      hours: hoursSince(issue.createdAt, now),
      holds: holds.get(issue.number) ?? 0,
    }))
    .toSorted(byHolds);
  return { ownerCount: waiting.length, owner: waiting.slice(0, shown) };
}

function shownOf(ports: CandidatePorts): number {
  return ports.stall?.ownerWaits ?? 0;
}

function detailOf(waits: OwnerWaits): Readonly<Record<string, JSONValue>> {
  return { ownerCount: waits.ownerCount, owner: waits.owner.map((each) => ({ ...each })) };
}

export function ownerFieldsOf(
  ports: CandidatePorts,
  input: Omit<OwnerWaitsInput, 'shown'>,
): Readonly<Record<string, JSONValue>> {
  const shown = shownOf(ports);
  return shown === 0 ? {} : detailOf(ownerWaitsOf({ ...input, shown }));
}

function pictureOf(waits: OwnerWaits): string {
  const rows = waits.owner.map(({ issue, holds }) => [issue, holds]);
  return JSON.stringify([waits.ownerCount, rows]);
}

export function noteOwnerWaits(ports: CandidatePorts, shared: Shared): void {
  const shown = shownOf(ports);
  if (shown === 0) return;
  const { board, details, now } = shared;
  const state = ports.state.get();
  const window = windowOf(ports.limits, now);
  const { roots } = flowChainOf({
    board,
    blockers: (issue) => details.knownBlockers?.(issue),
    cooling: (line) => cooldownSkip(line, state, window) !== undefined,
  });
  const waits = ownerWaitsOf({ board, roots, now, shown });
  const picture = pictureOf(waits);
  const memory = ports.memory.ownerWaits;
  const { said } = memory;
  if (said === undefined && waits.ownerCount === 0) return;
  if (said?.picture === picture && now - said.at < OWNER_REPEAT_MS) return;
  memory.said = { at: now, picture };
  ports.log.event({ event: 'owner-waits', detail: detailOf(waits) });
}
