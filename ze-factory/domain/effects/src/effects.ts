import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { entryFor } from '@better-effect/zf-state';
import { readLedger } from './ledger-safe.ts';
import type { LedgerEntry } from '@better-effect/zf-state';
import { changedApplied } from './effect-applied.ts';
import { ownershipGate } from './effect-own.ts';
import { resolveEffects } from './effect-resolve.ts';
import type { Resolved } from './effect-resolve.ts';
import { threadsOnce } from './effect-thread.ts';
import type { ThreadRead } from './effect-thread.ts';
import { snapshotUnreadable, upfront } from './effect-upfront.ts';
import { headReceipt } from './effect-push-plan.ts';
import { currentRun, gathered, landedEntry, oneEffect, precheck } from './effect-step.ts';
import type { Step } from './effect-step.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';
import type { ResultEffect, StateError, RunRecord } from '@better-effect/zf-model';

export { readBack } from './effect-back.ts';
export { readLedger } from './ledger-safe.ts';
export { ownershipGate } from './effect-own.ts';
export { retryLine } from './effect-retry.ts';
export { isGuarded } from './effect-step.ts';
export type { AttemptLedger } from '@better-effect/zf-ports';
export type { LedgerEntry, Receipt } from '@better-effect/zf-state';
export type { Gate } from './effect-own.ts';
export type {
  EffectDeps,
  EffectEnd,
  EffectInput,
  Eligibility,
  PushPlan,
  ReleaseOutcome,
} from './effect-types.ts';

interface Before {
  readonly end: EffectEnd | undefined;
  readonly released: boolean;
}

function logResolved(d: EffectDeps, slot: string, resolved: Resolved): void {
  if (resolved.notes.length > 0) {
    d.log.event({ slot, event: 'effect-resolved', detail: { replaced: [...resolved.notes] } });
  }
  if (resolved.retargeted.length > 0) {
    d.log.event({
      slot,
      event: 'effect-retargeted',
      detail: { replaced: [...resolved.retargeted] },
    });
  }
}

function releasesAt(i: EffectInput, index: number): boolean {
  return index === i.plan.at && i.plan.row?.release === 'before-swap';
}

function releaseBefore(d: EffectDeps, i: EffectInput, index: number): Op<Before, StateError> {
  return op<{ errors: StateError }>('release-before-swap')(async (ctx) => {
    const reason = i.plan.reason;
    if (reason === undefined) return { end: undefined, released: false };
    const outcome = await ctx.use(d.release(reason));
    if (outcome === 'lost') {
      return { end: { kind: 'ownership-lost', index, holderState: undefined }, released: false };
    }
    if (outcome === 'unknown') {
      return {
        end: {
          kind: 'failed-no-write',
          index,
          cause: 'release-unknown',
          retry: undefined,
          stop: undefined,
        },
        released: false,
      };
    }
    return outcome === 'not-clean'
      ? {
          end: {
            kind: 'refused',
            index,
            why: 'the worktree is not clean: commit your work, and keep the effect `push` in the result; do not run `git push`',
          },
          released: false,
        }
      : { end: undefined, released: true };
  });
}

function gateBefore(d: EffectDeps, run: RunRecord, index: number): Op<EffectEnd | undefined> {
  return op('gate-before-effect')(async (ctx) => {
    const gate = await ctx.use(ownershipGate(d, run));
    if (gate.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: gate.holderState };
    }
    return gate.kind === 'unknown-used-up'
      ? { kind: 'failed-no-write', index, cause: gate.cls, retry: undefined, stop: undefined }
      : undefined;
  });
}

function beforeEffect(s: Step, released: boolean): Op<Before, StateError> {
  return op<{ errors: StateError }>('before-effect')(async (ctx) => {
    const { d, i, run, index } = s;
    if (releasesAt(i, index)) {
      const refused = entryFor(s.ledger, index).intent ? undefined : await ctx.use(precheck(s));
      if (refused !== undefined) return { end: refused, released };
      const made = await ctx.use(releaseBefore(d, i, index));
      if (made.end !== undefined) return made;
      return { end: await ctx.use(gateBefore(d, currentRun(d, i), index)), released: true };
    }
    return { end: await ctx.use(gateBefore(d, run, index)), released };
  });
}

interface Begun {
  readonly end: EffectEnd | undefined;
  readonly i: EffectInput;
  readonly effects: readonly ResultEffect[];
  readonly start: number;
  readonly threads?: ThreadRead | undefined;
}

function begin(d: EffectDeps, given: EffectInput): Op<Begun, StateError> {
  return op<{ errors: StateError }>('begin-effects')(async (ctx) => {
    const start = currentRun(d, given).effectsDone;
    const raw = given.result.effects;
    const stop = (end: EffectEnd | undefined): Begun => ({ end, i: given, effects: raw, start });
    const changed = await ctx.use(changedApplied(d, given));
    if (changed !== undefined) return stop(changed);
    if (start >= raw.length) return stop(undefined);
    const lost = await ctx.use(gateBefore(d, currentRun(d, given), start));
    if (lost !== undefined) return stop(lost);
    const g = await ctx.use(gathered(d, given));
    if (g === undefined) return stop(snapshotUnreadable(start));
    const resolved = await ctx.use(resolveEffects(d, given, start, g));
    logResolved(d, given.slot, resolved);
    const i: EffectInput = { ...given, plan: resolved.plan };
    const threads = await ctx.use(
      threadsOnce(d, resolved.effects, i.run.pull ?? g.snapshot.pull?.number),
    );
    const refused = await ctx.use(upfront(d, i, resolved.effects, g, threads));
    return { end: refused, i, effects: resolved.effects, start, threads };
  });
}

function skipPush(step: Step): Op<void, StateError> {
  return op<{ errors: StateError }>('skip-push')(async (ctx) => {
    const mine = entryFor(step.ledger, step.index);
    const receipt = mine.done?.receipt ?? (await ctx.use(headReceipt(step.d, step.i)));
    await ctx.use(landedEntry(step, receipt, mine.done === undefined));
  });
}

export function runEffects(d: EffectDeps, given: EffectInput): Op<EffectEnd, StateError> {
  return op<{ errors: StateError }>('run-effects')(async (ctx) => {
    const begun = await ctx.use(begin(d, given));
    if (begun.end !== undefined) return begun.end;
    const { i, effects, start, threads } = begun;
    const first = { guarded: false };
    let released = i.run.finish.released;
    for (let index = start; index < effects.length; index += 1) {
      const effect = effects[index];
      if (effect === undefined) break;
      const run = currentRun(d, i);
      const ledger: readonly LedgerEntry[] = await ctx.use(readLedger(d.files, run.runDir));
      const step: Step = { d, i, index, effect, ledger, run, threads };
      if (effect.kind === 'push' && i.push?.kind === 'nothing-to-push') {
        await ctx.use(skipPush(step));
        continue;
      }
      const before = await ctx.use(beforeEffect(step, released));
      if (before.end !== undefined) return before.end;
      released = before.released;
      const stop = await ctx.use(oneEffect(step, first));
      if (stop !== undefined) return stop.end;
    }
    return { kind: 'done', effectsDone: effects.length, released };
  });
}
