import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried, valueOp } from '@better-effect/zf-model';
import type { AgentStatus, JSONValue, StateError } from '@better-effect/zf-model';
import {
  failed,
  lineOf,
  MAX_FOLLOW_SENDS,
  MAX_ORDER_SENDS,
  notReadyMsOf,
  PROOF_WINDOW_MS,
  submitWaitMsOf,
  waiting,
} from './launch-kit.ts';
import type { LaunchDeps, Target } from './launch-kit.ts';
import { boxVerdict, lineMark, SUBMIT_KEY } from './launch-box.ts';
import type { Sight } from './launch-box.ts';
import { matchDialog, showsDialog } from './dialogs.ts';
import { answerDialog } from './launch-dialog.ts';
import { agentNow, resultThere, started, waitTurn } from './launch-turn.ts';
import { dialogsOf, startedHere } from './session-kit.ts';
import { patchSlot, slotOf } from '@better-effect/zf-state';
import type { SendOutcome } from './launch-types.ts';

export type Proved = SendOutcome | { readonly kind: 'resend' };
type Look =
  | { readonly kind: 'turn' | 'lost' | 'dialog' }
  | { readonly kind: 'unread'; readonly why: string }
  | {
      readonly kind: 'sight';
      readonly sight: Sight;
      readonly status: AgentStatus;
      readonly screen: string;
    };
interface Attempt {
  readonly line: string;
  readonly again: boolean;
  readonly round: number;
}

const IDLE: readonly AgentStatus[] = Object.freeze(['idle', 'done']);

function say(
  deps: LaunchDeps,
  target: Target,
  event: string,
  detail: Readonly<Record<string, JSONValue>>,
): void {
  const record = slotOf(deps.book.get(), target.slot);
  deps.log.event({
    slot: target.slot,
    ...(record?.run === null || record?.run === undefined ? {} : { runId: record.run.runId }),
    event,
    detail: { mode: target.mode.kind, harness: record?.harness ?? 'unknown', ...detail },
  });
}

function lineFor(deps: LaunchDeps, target: Target): string {
  const record = slotOf(deps.book.get(), target.slot);
  if (record?.run === null || record?.run === undefined) return '';
  const made = lineOf(record, record.run, target.mode);
  return 'line' in made ? made.line : '';
}

function stale(deps: LaunchDeps, target: Target): boolean {
  if (target.mode.kind === 'follow') {
    const first = deps.memory.unproven.get(target.key) ?? deps.clock.now();
    return deps.clock.now() - first >= notReadyMsOf(deps);
  }
  const sentAt = Date.parse(slotOf(deps.book.get(), target.slot)?.run?.promptSentAt ?? '');
  const from = Number.isNaN(sentAt)
    ? (deps.memory.firstTry.get(target.key) ?? deps.clock.now())
    : sentAt;
  return deps.clock.now() - from >= notReadyMsOf(deps);
}

function unverified(deps: LaunchDeps, target: Target, why: string, line: string): Proved {
  if (target.mode.kind === 'follow' && !deps.memory.unproven.has(target.key)) {
    deps.memory.unproven.set(target.key, deps.clock.now());
  }
  const over = stale(deps, target);
  say(deps, target, 'send-unverified', { why, final: over, ...lineMark(line) });
  if (!over) return waiting('send-unverified');
  deps.memory.unproven.delete(target.key);
  return failed('send-unverified');
}

function resent(deps: LaunchDeps, target: Target): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-resend')(async (ctx): Promise<Proved> => {
    deps.memory.unproven.delete(target.key);
    const run = slotOf(deps.book.get(), target.slot)?.run;
    const used =
      target.mode.kind === 'order'
        ? (run?.promptAttempts ?? MAX_ORDER_SENDS)
        : (deps.memory.followSends.get(target.key) ?? MAX_FOLLOW_SENDS);
    const limit = target.mode.kind === 'order' ? MAX_ORDER_SENDS : MAX_FOLLOW_SENDS;
    if (used >= limit) return failed('prompt-not-delivered');
    if (target.mode.kind === 'order') {
      await ctx.use(
        patchSlot(deps.book, target.slot, (record) => ({ ...record, phase: 'ordered' })),
      );
    }
    return { kind: 'resend' };
  });
}

function dialogOnScreen(deps: LaunchDeps, slot: string, screen: string): boolean {
  if (showsDialog(screen)) return true;
  const record = slotOf(deps.book.get(), slot);
  if (record === undefined) return false;
  return matchDialog(screen, deps.dialogs ?? dialogsOf(deps, record.harness), 'run') !== undefined;
}

function look(deps: LaunchDeps, target: Target, line: string): Op<Look> {
  return op('launch-look')(async (ctx): Promise<Look> => {
    const agent = await ctx.use(agentNow(deps, target));
    if (agent.kind === 'unread') return { kind: 'unread', why: `agent ${agent.code}` };
    if (agent.kind !== 'still') return { kind: agent.kind };
    const read = await ctx.use(tried(deps.core.read(target.slot)));
    if (!read.ok) return { kind: 'unread', why: `screen ${read.error.code}` };
    if (dialogOnScreen(deps, target.slot, read.value)) return { kind: 'dialog' };
    const sight = boxVerdict(deps, target, read.value, line);
    return { kind: 'sight', sight, status: agent.status, screen: read.value };
  });
}

function blocked(deps: LaunchDeps, target: Target): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-proof-blocked')(async (ctx): Promise<Proved> => ({
    kind: 'blocked',
    dialog: await ctx.use(answerDialog(deps, { slot: target.slot })),
  }));
}

function retyped(
  deps: LaunchDeps,
  target: Target,
  at: Attempt,
  why: string,
): Op<Proved, StateError> {
  say(deps, target, 'send-lost', { why, ...lineMark(at.line) });
  return resent(deps, target);
}

function sighted(
  deps: LaunchDeps,
  target: Target,
  at: Attempt,
  seen: Extract<Look, { kind: 'sight' }>,
): Op<Proved, StateError> {
  switch (seen.sight.verdict) {
    case 'typed':
      return IDLE.includes(seen.status)
        ? resubmit(deps, target, at)
        : valueOp<Proved>(unverified(deps, target, `status ${seen.status}`, at.line));
    case 'lost':
      if (!IDLE.includes(seen.status) || (at.again && seen.screen.includes(target.proof))) {
        return valueOp<Proved>(unverified(deps, target, 'delivery uncertain', at.line));
      }
      return at.round === 1
        ? retyped(deps, target, at, seen.sight.why)
        : valueOp<Proved>(unverified(deps, target, `${seen.sight.why} after submit`, at.line));
    case 'unknown':
      return valueOp<Proved>(unverified(deps, target, seen.sight.why, at.line));
    default:
      return seen.sight.verdict satisfies never;
  }
}

function afterLook(
  deps: LaunchDeps,
  target: Target,
  at: Attempt,
  seen: Look,
): Op<Proved, StateError> {
  switch (seen.kind) {
    case 'turn':
      return started(deps, target);
    case 'lost':
      return valueOp<Proved>(failed('session-lost'));
    case 'dialog':
      return blocked(deps, target);
    case 'unread':
      return valueOp<Proved>(unverified(deps, target, seen.why, at.line));
    case 'sight':
      if (at.again && seen.status === 'done' && !deps.memory.turnAtSend.has(target.key)) {
        return valueOp<Proved>(unverified(deps, target, 'no turn baseline', at.line));
      }
      return sighted(deps, target, at, seen);
    default:
      return seen satisfies never;
  }
}

function hostCheck(deps: LaunchDeps, target: Target): Op<Proved | undefined> {
  return op('launch-host-check')(async (ctx): Promise<Proved | undefined> => {
    const instance = await ctx.use(tried(deps.core.instanceID()));
    if (!instance.ok) return unverified(deps, target, 'host id unread', lineFor(deps, target));
    const record = slotOf(deps.book.get(), target.slot);
    if (record === undefined || !startedHere(record, instance.value)) return failed('session-lost');
    return undefined;
  });
}

function resubmit(deps: LaunchDeps, target: Target, at: Attempt): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-resubmit')(async (ctx): Promise<Proved> => {
    const mark = lineMark(at.line);
    const left = deps.times.submitTries - at.round;
    say(deps, target, 'send-unsubmitted', { try: at.round, left: Math.max(0, left), ...mark });
    if (left < 0) return failed('prompt-not-accepted');
    const host = await ctx.use(hostCheck(deps, target));
    if (host !== undefined) return host;
    const pressed = await ctx.use(tried(deps.core.keys(target.slot, [SUBMIT_KEY])));
    if (!pressed.ok) return unverified(deps, target, `keys ${pressed.error.code}`, at.line);
    say(deps, target, 'send-resubmitted', { try: at.round, ...mark });
    const turn = await ctx.use(waitTurn(deps, target, submitWaitMsOf(deps)));
    if (turn === 'lost') return failed('session-lost');
    if (turn === 'turn' || (await ctx.use(resultThere(deps, target)))) {
      return ctx.use(started(deps, target));
    }
    const seen = await ctx.use(look(deps, target, at.line));
    return ctx.use(afterLook(deps, target, { ...at, round: at.round + 1 }, seen));
  });
}

export function verifySend(
  deps: LaunchDeps,
  target: Target,
  again: boolean,
): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-verify')(async (ctx): Promise<Proved> => {
    if (await ctx.use(resultThere(deps, target))) return ctx.use(started(deps, target));
    const line = lineFor(deps, target);
    const seen = await ctx.use(look(deps, target, line));
    return ctx.use(afterLook(deps, target, { line, again, round: 1 }, seen));
  });
}

export function proveTurn(
  deps: LaunchDeps,
  target: Target,
  again: boolean,
): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-prove')(async (ctx): Promise<Proved> => {
    const turn = await ctx.use(waitTurn(deps, target, PROOF_WINDOW_MS));
    if (turn === 'lost') return failed('session-lost');
    if (turn === 'turn' && !again) return ctx.use(started(deps, target));
    const host = await ctx.use(hostCheck(deps, target));
    if (host !== undefined) return host;
    if (turn === 'turn') return ctx.use(started(deps, target));
    return ctx.use(verifySend(deps, target, again));
  });
}
