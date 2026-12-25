import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { chooseWhole, claimRef } from '@better-effect/tools-pick';
import type { Board, Details, Pick, PullRequest } from '@better-effect/tools-pick';
import type { SlotRecord } from '@better-effect/zf-model';
import {
  PICK_LIMIT,
  cheapSkip,
  heldLimitsOf,
  holdOf,
  orderLines,
  windowOf,
  wipOf,
} from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { workerOf } from './candidate-worker.ts';
import { flowStateOf, flowWalk } from './flow-cap.ts';
import { statesOf } from './pick-states.ts';

export interface AheadLine {
  readonly number: number;
  readonly state: string;
  readonly branch: string;
  readonly pull: { readonly number: number; readonly headSha: string } | undefined;
}
export interface AheadPickInput {
  readonly board: Board;
  readonly details: Details;
  readonly now: number;
  readonly states: readonly string[];
  readonly want: number;
  readonly skip: ReadonlySet<number>;
}

const NONE: ReadonlySet<number> = Object.freeze(new Set<number>());
export const AHEAD_PICK_STATES: readonly string[] = Object.freeze(['red', 'green']);

function workersOf(ports: CandidatePorts, states: readonly string[]): readonly SlotRecord[] {
  const seen = new Set<string>();
  const found: SlotRecord[] = [];
  for (const slot of ports.state.get().slots) {
    if (slot.role !== 'worker') continue;
    const key = `${slot.model}|${slot.vendor}`;
    const own = statesOf(slot.model, ports.noDecision, ports.policy.topModels);
    const wanted = own.some((state) => states.includes(state));
    if (seen.has(key) || !wanted) continue;
    seen.add(key);
    found.push(slot);
  }
  return found;
}

function pullOf(board: Board, pick: Pick): PullRequest | undefined {
  return pick.pull === undefined
    ? undefined
    : board.pulls.find((pull) => pull.number === pick.pull);
}

function pullProblem(board: Board, pick: Pick): boolean {
  if (pick.pull === undefined) return false;
  const pull = pullOf(board, pick);
  return pull === undefined || !pull.trusted || !pull.sameRepository;
}

function usable(
  ports: CandidatePorts,
  input: AheadPickInput,
  view: { readonly slot: SlotRecord; readonly pick: Pick },
): boolean {
  const { slot, pick } = view;
  const state = ports.state.get();
  if (!input.states.includes(pick.state) || input.skip.has(pick.number)) return false;
  if (state.slots.some((each) => each.run?.issue === pick.number)) return false;
  if (input.board.claimRefs.has(claimRef(pick.state, pick.number))) return false;
  if (pullProblem(input.board, pick)) return false;
  const window = windowOf(ports.limits, input.now);
  if (cheapSkip(pick, slot, state, NONE, window) !== undefined) return false;
  if (flowWalk(pick, flowStateOf(input.board, ports.flow)).kind !== 'free') return false;
  return holdOf(pick, input.board, wipOf(ports.limitsText)).kind === 'free';
}

function lineOf(board: Board, pick: Pick): AheadLine {
  const pull = pullOf(board, pick);
  const own = pull?.branch;
  return {
    number: pick.number,
    state: pick.state,
    branch: own === undefined || own === '' ? `issue-${String(pick.number)}` : own,
    pull: pull === undefined ? undefined : { number: pull.number, headSha: pull.headSha },
  };
}

function picksOf(
  ports: CandidatePorts,
  input: AheadPickInput,
  slot: SlotRecord,
): Op<readonly AheadLine[]> {
  return op('ahead-picks-of-worker')(async (ctx) => {
    const read = await ctx.use(
      settle(
        chooseWhole(
          input.board,
          workerOf(slot, ports.policy, ports.noDecision, input.states),
          input.details,
          PICK_LIMIT,
          undefined,
          undefined,
          heldLimitsOf(wipOf(ports.limitsText)),
          undefined,
          ports.flow?.startedFirst,
        ),
      ),
    );
    if (read.kind === 'aborted') return panic(causeOf(read));
    if (read.kind !== 'ok') {
      ports.log.event({
        event: 'ahead-pick-failed',
        detail: { slot: slot.slot, reason: read.kind },
      });
      return [];
    }
    const allowed = read.value.filter((pick) => ports.states?.includes(pick.state) ?? true);
    return orderLines(allowed, ports.first)
      .filter((pick) => usable(ports, input, { slot, pick }))
      .map((pick) => lineOf(input.board, pick));
  });
}

interface Team {
  readonly slot: SlotRecord;
  readonly states: readonly string[];
  count: number;
}

function teamsOf(ports: CandidatePorts, wanted: readonly string[]): readonly Team[] {
  const teams = new Map<string, Team>();
  for (const slot of ports.state.get().slots) {
    if (slot.role !== 'worker') continue;
    const own = ports.slotStates?.(slot.slot);
    const states = statesOf(slot.model, ports.noDecision).filter(
      (state) => wanted.includes(state) && own?.includes(state) !== false,
    );
    if (states.length === 0) continue;
    const key = [slot.model, slot.vendor, ...states].join('|');
    const team = teams.get(key);
    if (team === undefined) teams.set(key, { slot, states, count: 1 });
    else team.count += 1;
  }
  return [...teams.values()];
}

export interface TeamLines {
  readonly weight: number;
  readonly lines: readonly AheadLine[];
}

export function sharedOut(teams: readonly TeamLines[], want: number): readonly AheadLine[] {
  const chosen = new Map<number, AheadLine>();
  const queues = teams.map((team) => ({ ...team, at: 0, taken: 0 }));
  while (chosen.size < want) {
    const open = queues.filter((queue) => queue.at < queue.lines.length);
    const [next] = open.toSorted(
      (left, right) => (left.taken + 1) / left.weight - (right.taken + 1) / right.weight,
    );
    const line = next?.lines[next.at];
    if (next === undefined || line === undefined) break;
    next.at += 1;
    if (chosen.has(line.number)) continue;
    chosen.set(line.number, line);
    next.taken += 1;
  }
  return [...chosen.values()];
}

export function readyLines(ports: CandidatePorts, input: AheadPickInput): Op<readonly AheadLine[]> {
  return op('ready-lines')(async (ctx) => {
    const found: TeamLines[] = [];
    for (const { slot, states, count } of teamsOf(ports, input.states)) {
      const lines = await ctx.use(picksOf(ports, { ...input, states }, slot));
      found.push({ weight: count, lines });
    }
    return sharedOut(found, input.want);
  });
}

function merged(lists: readonly (readonly AheadLine[])[], want: number): readonly AheadLine[] {
  const chosen = new Map<number, AheadLine>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let rank = 0; rank < longest && chosen.size < want; rank += 1) {
    for (const list of lists) {
      const line = list[rank];
      if (line !== undefined && !chosen.has(line.number) && chosen.size < want) {
        chosen.set(line.number, line);
      }
    }
  }
  return [...chosen.values()];
}

export function aheadLines(ports: CandidatePorts, input: AheadPickInput): Op<readonly AheadLine[]> {
  return op('ahead-lines')(async (ctx) => {
    const states = input.states.filter((state) => AHEAD_PICK_STATES.includes(state));
    const only = { ...input, states };
    const lists: (readonly AheadLine[])[] = [];
    for (const slot of workersOf(ports, states)) {
      lists.push(await ctx.use(picksOf(ports, only, slot)));
    }
    return merged(lists, input.want);
  });
}
