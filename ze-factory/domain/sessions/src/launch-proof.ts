import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, CORE_CODES, tried, valueOp } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import {
  ENTER_WINDOW_MS,
  failed,
  MAX_FOLLOW_SENDS,
  MAX_ORDER_SENDS,
  notReadyMsOf,
  PROOF_POLL_MS,
  PROOF_WINDOW_MS,
  READ_LINES,
  runFile,
  waiting,
} from './launch-kit.ts';
import type { LaunchDeps, Target } from './launch-kit.ts';
import { matchDialog, showsDialog } from './dialogs.ts';
import { answerDialog } from './launch-dialog.ts';
import { dialogsOf, nowIso, recordOf } from './session-kit.ts';
import { patchSlot } from '@better-effect/zf-state';
import type { SendOutcome } from './launch-types.ts';

export type Proved = SendOutcome | { readonly kind: 'resend' };
type Turn = 'turn' | 'lost' | 'none';
type Recent =
  | { readonly seen: 'text'; readonly text: string }
  | { readonly seen: 'busy' }
  | { readonly seen: 'error'; readonly code: string };

function tookTurn(agent: Agent | undefined, base: number | undefined): boolean {
  if (agent === undefined) return false;
  if (agent.status === 'working' || agent.status === 'blocked') return true;
  return base !== undefined && agent.turn > base;
}

function waitTurn(deps: LaunchDeps, target: Target, window: number): Op<Turn> {
  return op('launch-wait-turn')(async (ctx): Promise<Turn> => {
    const { slot } = target;
    const base = deps.memory.turnAtSend.get(target.key);
    for (let at = 0; at <= window; at += PROOF_POLL_MS) {
      const found = await ctx.use(tried(deps.core.agent(slot)));
      if (found.ok && found.value === undefined) return 'lost';
      if (tookTurn(found.ok ? found.value : undefined, base)) return 'turn';
      if (at + PROOF_POLL_MS <= window) {
        await deps.clock.sleep(PROOF_POLL_MS, { signal: ctx.signal });
      }
    }
    return 'none';
  });
}

function started(deps: LaunchDeps, target: Target): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-started')(async (ctx): Promise<SendOutcome> => {
    const at = nowIso(deps);
    await ctx.use(
      patchSlot(deps.book, target.slot, (record) => ({
        ...record,
        phase: 'running',
        run: record.run === null ? null : { ...record.run, lastActivityAt: at },
      })),
    );
    deps.memory.firstTry.delete(target.key);
    return { kind: 'started', beat: true };
  });
}

function resultThere(deps: LaunchDeps, target: Target): Op<boolean> {
  return op('launch-result-there')(async (ctx) => {
    const run = recordOf(deps, target.slot)?.run;
    if (target.mode.kind !== 'order' || run === null || run === undefined) return false;
    return ctx.use(deps.exists(runFile(run, RUN_FILES.result)));
  });
}

function recent(deps: LaunchDeps, slot: string): Op<Recent> {
  return op('launch-recent')(async (ctx): Promise<Recent> => {
    const read = await ctx.use(tried(deps.core.read(slot, READ_LINES)));
    if (read.ok) return { seen: 'text', text: read.value };
    return read.error.code === CORE_CODES.busy
      ? { seen: 'busy' }
      : { seen: 'error', code: read.error.code };
  });
}

function stale(deps: LaunchDeps, target: Target): boolean {
  const sentAt = Date.parse(recordOf(deps, target.slot)?.run?.promptSentAt ?? '');
  const from = Number.isNaN(sentAt)
    ? (deps.memory.firstTry.get(target.key) ?? deps.clock.now())
    : sentAt;
  return deps.clock.now() - from >= notReadyMsOf(deps);
}

function resent(deps: LaunchDeps, target: Target): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-resend')(async (ctx): Promise<Proved> => {
    const run = recordOf(deps, target.slot)?.run;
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

function undelivered(deps: LaunchDeps, target: Target, again: boolean): Op<Proved, StateError> {
  if (again) return resent(deps, target);
  return valueOp<Proved>(
    stale(deps, target) ? failed('prompt-not-accepted') : waiting('proof pending'),
  );
}

function dialogOnScreen(deps: LaunchDeps, slot: string, screen: string): boolean {
  if (showsDialog(screen)) return true;
  const record = recordOf(deps, slot);
  if (record === undefined) return false;
  return matchDialog(screen, deps.dialogs ?? dialogsOf(deps, record.harness), 'run') !== undefined;
}

function entered(deps: LaunchDeps, target: Target, screen: string): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-enter')(async (ctx): Promise<SendOutcome> => {
    if (dialogOnScreen(deps, target.slot, screen)) {
      return { kind: 'blocked', dialog: await ctx.use(answerDialog(deps, { slot: target.slot })) };
    }
    await ctx.use(tried(deps.core.keys(target.slot, ['enter'])));
    const turn = await ctx.use(waitTurn(deps, target, ENTER_WINDOW_MS));
    if (turn === 'lost') return failed('session-lost');
    if (turn === 'turn' || (await ctx.use(resultThere(deps, target)))) {
      return ctx.use(started(deps, target));
    }
    return failed('prompt-not-accepted');
  });
}

function afterText(
  deps: LaunchDeps,
  target: Target,
  recentText: Recent,
  again: boolean,
): Op<Proved, StateError> {
  switch (recentText.seen) {
    case 'error':
      return op<{ errors: StateError }>('launch-proof-error')(async () =>
        Promise.resolve(waiting(`${deps.core.name}: ${recentText.code}`)),
      );
    case 'busy':
      return op<{ errors: StateError }>('launch-proof-busy')(async (ctx): Promise<Proved> => {
        const turn = await ctx.use(waitTurn(deps, target, 0));
        if (turn === 'lost') return failed('session-lost');
        return turn === 'turn' ? ctx.use(started(deps, target)) : waiting('proof pending');
      });
    case 'text':
      return recentText.text.includes(target.proof)
        ? entered(deps, target, recentText.text)
        : undelivered(deps, target, again);
    default:
      return recentText satisfies never;
  }
}

function afterWindow(deps: LaunchDeps, target: Target, again: boolean): Op<Proved, StateError> {
  return op<{ errors: StateError }>('launch-after-window')(async (ctx): Promise<Proved> => {
    if (await ctx.use(resultThere(deps, target))) return ctx.use(started(deps, target));
    const text = await ctx.use(recent(deps, target.slot));
    return ctx.use(afterText(deps, target, text, again));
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
    if (turn === 'turn') return ctx.use(started(deps, target));
    return ctx.use(afterWindow(deps, target, again));
  });
}
