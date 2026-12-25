import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { timedBy } from '@better-effect/zf-model';
import { entryFor } from '@better-effect/zf-state';
import { readLedger } from './ledger-safe.ts';
import type { LedgerEntry } from '@better-effect/zf-state';
import { changedApplied } from './effect-applied.ts';
import {
  claimMarkersOf,
  currentRun,
  ownerOf,
  ownershipGate,
  unknownCauseOf,
} from './effect-own.ts';
import { knownAfter, knownBefore, youngOf } from './effect-known.ts';
import type { Gathered } from './effect-gather.ts';
import { owedNoticeOf, resumeNotice } from './effect-notice.ts';
import { resolveEffects } from './effect-resolve.ts';
import type { Resolved } from './effect-resolve.ts';
import { threadsOnce } from './effect-thread.ts';
import type { ThreadRead } from './effect-thread.ts';
import { upfront } from './effect-upfront.ts';
import { isUnreadable, unreadableEnd } from './effect-unreadable.ts';
import { headReceipt } from './effect-push-plan.ts';
import { gathered, landedEntry, oneEffect, precheck } from './effect-step.ts';
import type { FirstRun, Step } from './effect-step.ts';
import { needsFreshOwner, ownerProven } from './owner-proof.ts';
import type { Backed, EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';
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
  readonly g?: Gathered | undefined;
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

function openEnd(
  index: number,
  kind: 'kept' | 'failed-no-write',
  cause: string,
  retryAfterMs?: number,
): EffectEnd {
  return { kind, index, cause, retry: undefined, stop: undefined, retryAfterMs };
}

function releaseBefore(d: EffectDeps, i: EffectInput, index: number): Op<Before, StateError> {
  return op<{ errors: StateError }>('release-before-swap')(async (ctx) => {
    const reason = i.plan.reason;
    if (reason === undefined) return { end: undefined, released: false };
    const outcome = await ctx.use(timedBy(d.meter, 'effects:release', d.release(reason)));
    if (outcome === 'lost') {
      return { end: { kind: 'ownership-lost', index, holderState: undefined }, released: false };
    }
    if (typeof outcome !== 'string') {
      return { end: openEnd(index, 'kept', 'rate-limited', outcome.retryAfterMs), released: false };
    }
    if (outcome === 'unknown') {
      return { end: openEnd(index, 'failed-no-write', 'release-unknown'), released: false };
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

function gateBefore(
  d: EffectDeps,
  run: RunRecord,
  index: number,
  backed: Backed,
  fresh: boolean,
): Op<EffectEnd | undefined> {
  return op('gate-before-effect')(async (ctx) => {
    if (!fresh && ownerProven(d, run, backed.proof)) return undefined;
    const gate = await ctx.use(timedBy(d.meter, 'effects:owner', ownershipGate(d, run, backed)));
    if (gate.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: gate.holderState };
    }
    return gate.kind === 'unknown-used-up'
      ? {
          kind: 'failed-no-write',
          index,
          cause: unknownCauseOf(gate, gate.cls),
          retry: undefined,
          stop: undefined,
        }
      : undefined;
  });
}

function beforeEffect(s: Step, released: boolean, backed: Backed): Op<Before, StateError> {
  return op<{ errors: StateError }>('before-effect')(async (ctx) => {
    const { d, i, run, index } = s;
    if (releasesAt(i, index)) {
      const checked = entryFor(s.ledger, index).intent
        ? { end: undefined, g: s.known }
        : await ctx.use(precheck(s));
      if (checked.end !== undefined) return { end: checked.end, released };
      const made = await ctx.use(releaseBefore(d, i, index));
      if (made.end !== undefined) return made;
      const end = await ctx.use(gateBefore(d, currentRun(d, i), index, backed, true));
      return { end, released: true, g: youngOf(checked.g, d.clock.now()) };
    }
    const fresh = released || needsFreshOwner(s.effect.kind);
    return { end: await ctx.use(gateBefore(d, run, index, backed, fresh)), released };
  });
}

interface Begun {
  readonly end: EffectEnd | undefined;
  readonly i: EffectInput;
  readonly effects: readonly ResultEffect[];
  readonly start: number;
  readonly threads?: ThreadRead | undefined;
  readonly g?: Gathered | undefined;
}

function begin(d: EffectDeps, given: EffectInput, backed: Backed): Op<Begun, StateError> {
  return op<{ errors: StateError }>('begin-effects')(async (ctx) => {
    const start = currentRun(d, given).effectsDone;
    const raw = given.result.effects;
    const stop = (end: EffectEnd | undefined): Begun => ({ end, i: given, effects: raw, start });
    const changed = await ctx.use(changedApplied(d, given));
    if (changed !== undefined) return stop(changed);
    if (start >= raw.length) return stop(undefined);
    const lost = await ctx.use(
      gateBefore(d, currentRun(d, given), start, backed, given.run.finish.released),
    );
    if (lost !== undefined) return stop(lost);
    const g = await ctx.use(gathered(d, given));
    if (isUnreadable(g)) {
      const unknown = await ctx.use(gateBefore(d, currentRun(d, given), start, backed, true));
      return stop(unknown ?? unreadableEnd(d, start, g, false));
    }
    if (ownerOf(claimMarkersOf(g.snapshot.issueComments), given.run.runId).kind === 'lost') {
      const gone = await ctx.use(gateBefore(d, currentRun(d, given), start, backed, true));
      if (gone !== undefined) return stop(gone);
    }
    const resolved = await ctx.use(resolveEffects(d, given, start, g));
    logResolved(d, given.slot, resolved);
    const i: EffectInput = { ...given, plan: resolved.plan };
    const threads = await ctx.use(
      threadsOnce(d, resolved.effects, i.run.pull ?? g.snapshot.pull?.number),
    );
    const refused = await ctx.use(upfront(d, i, resolved.effects, g, threads));
    return { end: refused, i, effects: resolved.effects, start, threads, g };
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
    const run = currentRun(d, given);
    const stored = await ctx.use(owedNoticeOf(d, run.runDir, run));
    if (stored.kind === 'notice') return ctx.use(resumeNotice(d, run, stored.notice));
    if (stored.kind !== 'none') {
      d.log.event({ slot: given.slot, event: `owed-notice-${stored.kind}`, detail: {} });
    }
    if (stored.kind === 'unreadable') return unreadableNotice(run.effectsDone);
    return ctx.use(applyEffects(d, given));
  });
}

function unreadableNotice(index: number): EffectEnd {
  const cause = 'owed-notice-unreadable';
  return { kind: 'blocked', index, cause, retry: undefined, stop: undefined };
}

function applyEffects(d: EffectDeps, given: EffectInput): Op<EffectEnd, StateError> {
  return op<{ errors: StateError }>('apply-effects')(async (ctx) => {
    const backed: Backed = { done: false };
    const begun = await ctx.use(begin(d, given, backed));
    if (begun.end !== undefined) return begun.end;
    const { i, effects, start, threads } = begun;
    const first: FirstRun = { guarded: false };
    let released = i.run.finish.released;
    let known = begun.g;
    for (let index = start; index < effects.length; index += 1) {
      const effect = effects[index];
      if (effect === undefined) break;
      const now = currentRun(d, i);
      const ledger: readonly LedgerEntry[] = await ctx.use(readLedger(d.files, now.runDir));
      const step: Step = {
        d,
        i,
        index,
        effect,
        ledger,
        run: now,
        threads,
        known: knownBefore(known, effect),
        backed,
      };
      if (effect.kind === 'push' && i.push?.kind === 'nothing-to-push') {
        await ctx.use(skipPush(step));
        known = undefined;
        continue;
      }
      const before = await ctx.use(beforeEffect(step, released, backed));
      if (before.end !== undefined) return before.end;
      released = before.released;
      const warm = before.g ?? step.known;
      first.landed = undefined;
      const stop = await ctx.use(oneEffect({ ...step, known: warm }, first));
      if (stop !== undefined) return stop.end;
      known = knownAfter(warm, effect, entryFor(ledger, index).done !== undefined, first.landed);
    }
    return { kind: 'done', effectsDone: effects.length, released };
  });
}
