import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES, tried } from '@better-effect/zf-model';
import { RUN_FILES, roundOpened } from '@better-effect/zf-model';
import type { StateError, FollowUp, RunRecord } from '@better-effect/zf-model';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import { answerDialog } from './launch-dialog.ts';
import { gate } from './launch-gate.ts';
import type { Ready } from './launch-gate.ts';
import { followUpLine } from './launch-lines.ts';
import {
  failed,
  keyOf,
  mark,
  MAX_FOLLOW_SENDS,
  MAX_ORDER_REFUNDS,
  MAX_ORDER_SENDS,
  patchRecord,
  runFile,
  waiting,
} from './launch-kit.ts';
import type { LaunchDeps, Mode, Target } from './launch-kit.ts';
import { proveTurn } from './launch-proof.ts';
import { sameTarget, started } from './launch-turn.ts';
import { slotOf } from '@better-effect/zf-state';
import { nowIso, patchSession } from './session-kit.ts';
import type { BegunSend, FollowSend, SendInput, SendOutcome } from './launch-types.ts';

type FollowInput = SendInput & Pick<FollowSend, 'onSend'>;
type Go = Extract<Ready, { go: true }>;

function exhausted(deps: LaunchDeps, target: Target): Op<boolean> {
  return op('launch-exhausted')(async () => {
    if (target.mode.kind === 'order') {
      const run = slotOf(deps.book.get(), target.slot)?.run;
      return Promise.resolve((run?.promptAttempts ?? 0) >= MAX_ORDER_SENDS);
    }
    return Promise.resolve((deps.memory.followSends.get(target.key) ?? 0) >= MAX_FOLLOW_SENDS);
  });
}

function intent(deps: LaunchDeps, target: Target): Op<void, StateError> {
  return op<{ errors: StateError }>('launch-intent')(async (ctx) => {
    if (target.mode.kind === 'follow') {
      deps.memory.followSends.set(target.key, (deps.memory.followSends.get(target.key) ?? 0) + 1);
      return;
    }
    await ctx.use(
      patchRecord(deps, target.slot, (record) => ({
        ...record,
        phase: 'launched',
        run:
          record.run === null
            ? null
            : { ...record.run, promptAttempts: record.run.promptAttempts + 1 },
      })),
    );
  });
}

function sentRun(
  run: RunRecord,
  sent: { readonly at: string; readonly newRound: boolean },
): RunRecord {
  const timing = sent.newRound ? roundOpened(run.timing, sent.at) : run.timing;
  return {
    ...run,
    promptSentAt: sent.at,
    nudges: sent.newRound ? 0 : run.nudges,
    ...(timing === undefined ? {} : { timing }),
  };
}

function delivered(deps: LaunchDeps, target: Target): Op<void, StateError> {
  return op<{ errors: StateError }>('launch-delivered')(async (ctx) => {
    const record = slotOf(deps.book.get(), target.slot);
    const at = nowIso(deps);
    const newRound = target.mode.kind === 'order' || target.mode.followUp.kind !== 'nudge';
    await ctx.use(
      patchRecord(deps, target.slot, (held) => ({
        ...held,
        run: held.run === null ? null : sentRun(held.run, { at, newRound }),
      })),
    );
    await ctx.use(patchSession(deps, target.slot, { state: 'used' }));
    if (record !== undefined) await ctx.use(mark(deps, record, 'sent'));
  });
}

function refused(deps: LaunchDeps, target: Target): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-refused')(async (ctx): Promise<SendOutcome> => {
    if (target.mode.kind === 'order') {
      await ctx.use(patchRecord(deps, target.slot, (record) => ({ ...record, phase: 'ordered' })));
    }
    return { kind: 'blocked', dialog: await ctx.use(answerDialog(deps, { slot: target.slot })) };
  });
}

function refundedRun(run: RunRecord | null): RunRecord | null {
  return run === null ? null : { ...run, promptAttempts: Math.max(0, run.promptAttempts - 1) };
}

function unwritten(deps: LaunchDeps, target: Target, code: string): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-unwritten')(async (ctx): Promise<SendOutcome> => {
    if (target.mode.kind === 'order') {
      const refunded = deps.memory.refunds.get(target.key) ?? 0;
      const refund = refunded < MAX_ORDER_REFUNDS;
      if (refund) deps.memory.refunds.set(target.key, refunded + 1);
      await ctx.use(
        patchRecord(deps, target.slot, (record) => ({
          ...record,
          phase: 'ordered',
          run: refund ? refundedRun(record.run) : record.run,
        })),
      );
    }
    return waiting(`${deps.core.name}: ${code}`);
  });
}

function turnNoted(deps: LaunchDeps, target: Target): Op<boolean> {
  return op('launch-turn-noted')(async (ctx) => {
    const found = await ctx.use(tried(deps.core.agent(target.slot)));
    if (!found.ok) {
      deps.memory.turnAtSend.delete(target.key);
      return true;
    }
    if (found.value === undefined || !sameTarget(deps, target, found.value)) return false;
    deps.memory.turnAtSend.set(target.key, found.value.turn);
    return true;
  });
}

function dispatch(
  deps: LaunchDeps,
  ready: Go,
  onSend: FollowSend['onSend'],
): Op<SendOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('launch-dispatch')(
    async (ctx): Promise<SendOutcome | undefined> => {
      const { target, line } = ready;
      if (await ctx.use(exhausted(deps, target))) return failed('prompt-not-delivered');
      await ctx.use(intent(deps, target));
      if (!(await ctx.use(turnNoted(deps, target)))) return failed('session-lost');
      if (onSend !== undefined) await ctx.use(onSend(deps.memory.turnAtSend.get(target.key)));
      const sent = await ctx.use(tried(deps.core.send(target.slot, line)));
      if (sent.ok) {
        await ctx.use(delivered(deps, target));
        return undefined;
      }
      if (sent.error.unwritten === true) {
        return ctx.use(unwritten(deps, target, sent.error.code));
      }
      if (sent.error.code === CORE_CODES.blocked) return ctx.use(refused(deps, target));
      if (sent.error.code === CORE_CODES.statusMismatch || isNotFound(sent.error.code)) {
        return ctx.use(unwritten(deps, target, sent.error.code));
      }
      await ctx.use(delivered(deps, target));
      return undefined;
    },
  );
}

function resumed(deps: LaunchDeps, input: SendInput, mode: Mode): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-resume')(async (ctx): Promise<SendOutcome> => {
    const run = slotOf(deps.book.get(), input.slot)?.run;
    if (run === null || run === undefined) return waiting('no run');
    if (input.ownership === 'unknown') return waiting('ownership unknown');
    if (input.ownership === 'lost') return failed('ownership-lost');
    if (!deps.memory.firstTry.has(run.runId)) deps.memory.firstTry.set(run.runId, deps.clock.now());
    const target: Target = {
      slot: input.slot,
      coreId: input.coreId,
      mode,
      key: run.runId,
      proof: run.runId,
    };
    return ctx.use(proven(deps, input, mode, target, true));
  });
}

function proven(
  deps: LaunchDeps,
  input: FollowInput,
  mode: Mode,
  target: Target,
  again: boolean,
): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-proven')(async (ctx): Promise<SendOutcome> => {
    const proved = await ctx.use(proveTurn(deps, target, again));
    return proved.kind === 'resend' ? ctx.use(deliver(deps, input, mode)) : proved;
  });
}

function followTarget(deps: LaunchDeps, input: SendInput, mode: Mode): Target | undefined {
  const run = slotOf(deps.book.get(), input.slot)?.run;
  if (mode.kind !== 'follow' || run?.runId !== mode.followUp.runId) return undefined;
  const made = followUpLine(mode.followUp);
  if (!('line' in made)) return undefined;
  const key = keyOf(run, mode, made.proof);
  return { slot: input.slot, coreId: input.coreId, mode, key, proof: made.proof };
}

function unprovenFollow(deps: LaunchDeps, input: SendInput, mode: Mode): Target | undefined {
  const target = followTarget(deps, input, mode);
  return target !== undefined && deps.memory.unproven.has(target.key) ? target : undefined;
}

function deliver(deps: LaunchDeps, input: FollowInput, mode: Mode): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-deliver')(async (ctx): Promise<SendOutcome> => {
    const record = slotOf(deps.book.get(), input.slot);
    if (mode.kind === 'order' && record?.phase === 'launched') {
      return ctx.use(resumed(deps, input, mode));
    }
    const waited = unprovenFollow(deps, input, mode);
    if (waited !== undefined && input.ownership === 'own') {
      return ctx.use(proven(deps, input, mode, waited, true));
    }
    const ready = await ctx.use(gate(deps, { ...input, mode }));
    if (!ready.go) return ready.outcome;
    const stop = await ctx.use(dispatch(deps, ready, input.onSend));
    if (stop !== undefined) return stop;
    return ctx.use(proven(deps, input, mode, ready.target, false));
  });
}

function answered(deps: LaunchDeps, target: Target): Op<boolean> {
  return op('launch-follow-answered')(async (ctx) => {
    const run = slotOf(deps.book.get(), target.slot)?.run;
    if (run === null || run === undefined) return false;
    return ctx.use(deps.exists(runFile(run, RUN_FILES.result)));
  });
}

function begunFollow(
  deps: LaunchDeps,
  input: FollowInput,
  mode: Mode,
  begun: BegunSend,
): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-begun-follow')(async (ctx): Promise<SendOutcome> => {
    const { memory } = deps;
    const target = followTarget(deps, input, mode);
    if (target === undefined || input.ownership !== 'own' || memory.followSends.has(target.key)) {
      return ctx.use(deliver(deps, input, mode));
    }
    memory.followSends.set(target.key, 1);
    if (begun.turn !== undefined) memory.turnAtSend.set(target.key, begun.turn);
    const proved = (await ctx.use(answered(deps, target)))
      ? await ctx.use(started(deps, target))
      : await ctx.use(proveTurn(deps, target, true));
    if (proved.kind === 'resend') return ctx.use(deliver(deps, input, mode));
    if (proved.kind !== 'failed') await ctx.use(delivered(deps, target));
    return proved;
  });
}

export function sendOrder(deps: LaunchDeps, input: SendInput): Op<SendOutcome, StateError> {
  return deliver(deps, input, {
    kind: 'order',
    ...(input.order === undefined ? {} : { explicit: input.order }),
  });
}

export function sendFollowUp(
  deps: LaunchDeps,
  input: SendInput & FollowSend & { readonly followUp: FollowUp },
): Op<SendOutcome, StateError> {
  const { followUp, begun, ...rest } = input;
  const mode: Mode = { kind: 'follow', followUp };
  return op<{ errors: StateError }>('launch-follow')(async (ctx): Promise<SendOutcome> => {
    const run = slotOf(deps.book.get(), input.slot)?.run;
    if (run === undefined || run === null) return waiting('no run');
    if (run.runId !== followUp.runId) return failed('ownership-lost');
    return ctx.use(
      begun === undefined ? deliver(deps, rest, mode) : begunFollow(deps, rest, mode, begun),
    );
  });
}
