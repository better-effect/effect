import { OWN_HINT, URGENT_PRIORITIES } from '@better-effect/tools-pick';
import type { Board, HeldLimits, Pick } from '@better-effect/tools-pick';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { skipOf, skipWhyOf } from '@better-effect/zf-model';
import type { Cooldown, FailureWindow } from '@better-effect/zf-model';
import type { DirectorState, Skip, SlotRecord } from '@better-effect/zf-model';
import { limitOf } from '@better-effect/zf-process-rules';
import type { LimitRead } from '@better-effect/zf-process-rules';
import { slotHeld } from './candidate-holds.ts';

export { PICK_LIMIT } from '@better-effect/tools-pick';
export const NOT_COUNTED: readonly string[] = Object.freeze([
  'wait:owner',
  'epic',
  'kind:tracking',
  'kind:process-polish',
]);

export interface Guard {
  readonly key: 'wip-plan' | 'wip-code';
  readonly stages: readonly string[];
}

export const NEW_WORK: Readonly<Record<string, Guard>> = Object.freeze({
  plan: Object.freeze({ key: 'wip-plan', stages: Object.freeze(['plan-review']) } as const),
  red: Object.freeze({
    key: 'wip-code',
    stages: Object.freeze(['red-review', 'green', 'code-review', 'merge']),
  } as const),
});

export type HoldCheck =
  | { readonly kind: 'free' }
  | {
      readonly kind: 'held';
      readonly guard: Guard['key'];
      readonly count: number;
      readonly limit: number;
      readonly hard: boolean;
    }
  | {
      readonly kind: 'held-invalid';
      readonly guard: Guard['key'];
      readonly line: string | undefined;
    };

export interface Wip {
  readonly 'wip-plan': LimitRead;
  readonly 'wip-code': LimitRead;
}

function heldLimitOf(limit: LimitRead): number {
  return limit.kind === 'invalid' ? 0 : limit.value;
}

export function heldLimitsOf(wip: Wip): HeldLimits {
  return { plan: heldLimitOf(wip['wip-plan']), code: heldLimitOf(wip['wip-code']) };
}

function waitingIn(board: Board, stages: readonly string[]): Board['issues'] {
  return board.issues.filter((issue) => {
    if (issue.labels.some((label) => NOT_COUNTED.includes(label))) return false;
    return stages.some((stage) => issue.labels.includes(`stage:${stage}`));
  });
}

function isHard(guard: Guard['key'], waiting: Board['issues'], limit: number): boolean {
  return guard === 'wip-plan' && waiting.filter((issue) => issue.blockedBy === 0).length >= limit;
}

export function holdOf(line: Pick, board: Board, wip: Wip): HoldCheck {
  const guard = NEW_WORK[line.state];
  if (guard === undefined || line.pull !== undefined || URGENT_PRIORITIES.includes(line.priority)) {
    return { kind: 'free' };
  }
  const limit = wip[guard.key];
  if (limit.kind === 'invalid') return { kind: 'held-invalid', guard: guard.key, line: limit.line };
  const waiting = waitingIn(board, guard.stages);
  const count = waiting.length;
  return count >= limit.value
    ? {
        kind: 'held',
        guard: guard.key,
        count,
        limit: limit.value,
        hard: isHard(guard.key, waiting, limit.value),
      }
    : { kind: 'free' };
}

export function hardSkip(hold: HoldCheck, state: DirectorState): Skip | undefined {
  if (hold.kind !== 'held' || !hold.hard || state.caps.only !== null) return undefined;
  const why = `plan review is full: ${String(hold.count)} of ${String(hold.limit)}`;
  return skipOf('not-pickable', why);
}

export function orderLines(picks: readonly Pick[], first: readonly number[]): readonly Pick[] {
  const own = picks.filter((pick) => pick.hint === OWN_HINT);
  const rest = picks.filter((pick) => pick.hint !== OWN_HINT);
  const wanted = first.flatMap((number) => {
    const found = rest.find((pick) => pick.number === number);
    return found === undefined ? [] : [found];
  });
  return [...own, ...wanted, ...rest.filter((pick) => !wanted.includes(pick))];
}

export function missingFirst(picks: readonly Pick[], first: readonly number[]): readonly number[] {
  return first.filter((number) => !picks.some((pick) => pick.number === number));
}

function movedLabel(cooldown: Cooldown, line: Pick): boolean {
  return cooldown.stage !== undefined && cooldown.stage !== line.state;
}

function afterMove(cooldown: Cooldown, line: Pick): Cooldown {
  const model = movedLabel(cooldown, line) ? { ...cooldown, failures: 0 } : cooldown;
  const { director, ...rest } = model;
  const moved = director?.stage !== undefined && director.stage !== line.state;
  return moved ? rest : model;
}

function cooldownSkip(line: Pick, state: DirectorState, window: FailureWindow): Skip | undefined {
  const cooldown = state.cooldowns.find((each) => each.issue === line.number);
  if (cooldown === undefined) return undefined;
  const why =
    Date.parse(cooldown.until) > window.now
      ? `cooldown until ${cooldown.until}`
      : skipWhyOf(afterMove(cooldown, line), window);
  return why === undefined ? undefined : skipOf('cooldown', why);
}

function prsSkip(line: Pick, state: DirectorState): Skip | undefined {
  const code = line.state === 'red' || line.state === 'green';
  const reached = state.caps.maxPrs !== null && state.counters.prsOpened >= state.caps.maxPrs;
  return code && reached && line.pull === undefined
    ? skipOf('not-pickable', '--max-prs reached')
    : undefined;
}

function listSkip(line: Pick, slot: SlotRecord, state: DirectorState): Skip | undefined {
  const holder = state.slots.find(
    (other) => other.slot !== slot.slot && other.run?.issue === line.number,
  );
  if (holder !== undefined) return skipOf('live-claim', `held as a run by ${holder.slot}`);
  return state.caps.only !== null && !state.caps.only.includes(line.number)
    ? skipOf('not-pickable', 'not on --only')
    : undefined;
}

export function samePullSkip(line: Pick, state: DirectorState): Skip | undefined {
  const holder = state.slots.find(
    (other) => line.pull !== undefined && other.run?.pull === line.pull,
  );
  return holder === undefined
    ? undefined
    : skipOf('live-claim', `PR #${String(line.pull)} is held by a run of ${holder.slot}`);
}

export const RESERVED = 'checked by another slot in this tick';

export function cheapSkip(
  line: Pick,
  slot: SlotRecord,
  state: DirectorState,
  reserved: ReadonlySet<number>,
  window: FailureWindow,
): Skip | undefined {
  if (reserved.has(line.number)) {
    return skipOf('live-claim', RESERVED);
  }
  return listSkip(line, slot, state) ?? cooldownSkip(line, state, window) ?? prsSkip(line, state);
}

export function slotReady(slot: SlotRecord): boolean {
  const sessionOK = slot.session.state === 'ready' || slot.session.state === 'cleared';
  return slot.role === 'worker' && slot.run === null && slot.phase === 'free' && sessionOK;
}

function ready(slot: SlotRecord, agent: Agent | undefined, shell: boolean): boolean {
  const agentOK = agent === undefined ? shell : agent.status === 'idle' || agent.status === 'done';
  return slotReady(slot) && agentOK;
}

export function isFree(
  slot: SlotRecord,
  agent: Agent | undefined,
  state: DirectorState,
  input: { readonly now: number; readonly once: boolean; readonly shell: boolean },
): boolean {
  if (!ready(slot, agent, input.shell) || slotHeld(state, slot)) return false;
  if (slot.nextPickAt !== null && Date.parse(slot.nextPickAt) > input.now) return false;
  const perSlot = input.once ? 1 : state.caps.maxItemsPerSlot;
  if (perSlot !== null && slot.runsDone >= perSlot) return false;
  return state.caps.maxItems === null || state.counters.runs < state.caps.maxItems;
}

export function wipOf(text: string): Wip {
  return { 'wip-plan': limitOf(text, 'wip-plan'), 'wip-code': limitOf(text, 'wip-code') };
}
