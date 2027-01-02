import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, PUSH_CONTENT_REFUSED } from '@better-effect/zf-model';
import { WAIT_LABEL } from '@better-effect/zf-process-rules';
import type { ResultEffect, StateError, FailureClass, RunRecord } from '@better-effect/zf-model';
import type { ThreadRead } from './effect-thread.ts';
import type { Gathered } from './effect-gather.ts';
import { patchSlot } from '@better-effect/zf-state';
import { dropIntent } from './ledger-safe.ts';
import type { LedgerEntry, Receipt } from '@better-effect/zf-state';
import { ownershipGate, readOwner, unknownCauseOf } from './effect-own.ts';
import { retryLine } from './effect-retry.ts';
import type { Backed, EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

const BLOCKED: readonly FailureClass[] = Object.freeze(['credentials-lost', 'permission-denied']);

export function record(
  d: EffectDeps,
  i: EffectInput,
  index: number,
  receipt: Receipt,
): Op<void, StateError> {
  return op<{ errors: StateError }>('record-effect')(async (ctx) => {
    const opened = i.result.effects[index]?.kind === 'open-pr';
    await ctx.use(
      patchSlot(d.state, i.slot, (slot) =>
        slot.run === null
          ? slot
          : {
              ...slot,
              run: {
                ...slot.run,
                effectsDone: Math.max(slot.run.effectsDone, index + 1),
                head: receipt.head ?? slot.run.head,
                pull: receipt.pull ?? slot.run.pull,
              },
            },
      ),
    );
    if (opened) {
      await ctx.use(
        d.state.update((state) => ({
          ...state,
          counters: { ...state.counters, prsOpened: state.counters.prsOpened + 1 },
        })),
      );
      d.log.event({
        slot: i.slot,
        runId: i.run.runId,
        event: 'pr-opened',
        detail: { pull: receipt.pull ?? null },
      });
    }
  });
}

export function invalidEnd(
  d: EffectDeps,
  run: RunRecord,
  index: number,
  why: string,
  detail?: string,
): Op<EffectEnd> {
  return op('effect-invalid-transition')(async (ctx) => {
    const owner = await ctx.use(attempt(readOwner(d.tracker, run)));
    if (owner.kind === 'ok' && owner.value.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: owner.value.holderState };
    }
    return {
      kind: 'failed',
      index,
      cause: 'invalid-transition',
      retry: undefined,
      stop: `stop in transitions: ${why}`,
      ...detailed(detail),
    };
  });
}

export interface Step {
  readonly d: EffectDeps;
  readonly i: EffectInput;
  readonly index: number;
  readonly effect: ResultEffect;
  readonly ledger: readonly LedgerEntry[];
  readonly run: RunRecord;
  readonly threads?: ThreadRead | undefined;
  readonly known?: Gathered | undefined;
  readonly backed?: Backed | undefined;
  readonly swept?: boolean;
}

export function failedEnd(index: number, cause: string, retry?: string): EffectEnd {
  return { kind: 'failed', index, cause, retry, stop: undefined };
}

export function detailed(detail: string | undefined): { readonly detail?: string } {
  return detail === undefined || detail === '' ? {} : { detail };
}

function refusedWrite(s: Step, detail: string | undefined): Op<EffectEnd, StateError> {
  return op<{ errors: StateError }>('effect-refused-write')(async (ctx) => {
    await ctx.use(dropIntent(s.d.files, s.i.run.runDir, s.index, 'all'));
    await ctx.use(
      s.d.attempts.clear(s.i.order.issue.number, `${s.effect.kind}-${String(s.index)}`),
    );
    const text = detail === undefined || detail === '' ? 'no text' : detail;
    return {
      kind: 'refused',
      index: s.index,
      why: `the tracker refused the new issue and nothing was written (${text}). Send this effect again with a change that the tracker accepts, for example only labels that exist in the repository`,
    };
  });
}

export function usedUp(
  s: Step,
  used: {
    readonly cls: FailureClass;
    readonly attempts: number;
    readonly unwritten?: boolean;
    readonly detail?: string;
    readonly retryAfterMs?: number | undefined;
  },
): Op<EffectEnd, StateError> {
  const { cls, detail } = used;
  const retry = retryLine(cls, s.effect.kind, used.attempts, s.d.budgets[cls]);
  const more = detailed(detail);
  return op<{ errors: StateError }>('effect-used-up')(async (ctx) => {
    if (used.unwritten === true) {
      await ctx.use(dropIntent(s.d.files, s.i.run.runDir, s.index, 'newest'));
    }
    if (BLOCKED.includes(cls))
      return { kind: 'blocked', index: s.index, cause: cls, retry, stop: undefined, ...more };
    if (cls === 'rate-limited')
      return {
        kind: 'kept',
        index: s.index,
        cause: cls,
        retry,
        stop: undefined,
        retryAfterMs: used.retryAfterMs,
        ...more,
      };
    if (cls === 'invalid-transition' && s.effect.kind === 'file-issue') {
      return ctx.use(refusedWrite(s, detail));
    }
    if (cls === 'invalid-transition')
      return ctx.use(invalidEnd(s.d, s.run, s.index, `${s.effect.kind} was refused`, detail));
    if (cls === 'stale') return { ...failedEnd(s.index, cls, retry), ...more };
    const gate = await ctx.use(ownershipGate(s.d, s.run));
    if (gate.kind !== 'verified') {
      return {
        kind: 'failed-no-write',
        index: s.index,
        cause: unknownCauseOf(gate, cls),
        retry,
        stop: undefined,
        ...more,
      };
    }
    const kind = cls === 'outage' ? 'kept' : 'blocked';
    return { kind, index: s.index, cause: cls, retry, stop: undefined, ...more };
  });
}

export function contentBlocked(s: Step, why: string): Op<EffectEnd> {
  return op('effect-content-blocked')(async (ctx) => {
    const gate = await ctx.use(ownershipGate(s.d, s.run));
    if (gate.kind === 'lost') {
      return { kind: 'ownership-lost', index: s.index, holderState: gate.holderState };
    }
    const cause = why === '' ? PUSH_CONTENT_REFUSED : `${PUSH_CONTENT_REFUSED}: ${why}`;
    if (gate.kind !== 'verified') {
      return { kind: 'failed-no-write', index: s.index, cause, retry: undefined, stop: undefined };
    }
    const issue = s.i.order.issue.number;
    const text = `NEEDS-HUMAN push-content-refused: the remote refused the push of run ${s.i.run.runId} by a content rule of the repository (${why === '' ? 'GH013 or GH001' : why}). The commits stay in the worktree. A person must remove the secret or the large file from the commits, or allow the push in the repository settings.`;
    await ctx.use(attempt(s.d.tracker.postComment(issue, text)));
    await ctx.use(attempt(s.d.tracker.addLabel(issue, WAIT_LABEL)));
    return { kind: 'blocked', index: s.index, cause, retry: undefined, stop: undefined };
  });
}
