import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, isoOf, withBudget } from '@better-effect/zf-model';
import type { ResultEffect, StateError, FailureClass, RunRecord } from '@better-effect/zf-model';
import { checkEarly, checkEffect } from './effect-check.ts';
import type { CheckEnv, CheckExtras, PlannedVerdict, Refusal } from './effect-check.ts';
import { bodyOf, refsOf, unresolvedEnd } from './effect-body.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import { gather } from './effect-gather.ts';
import { reviewFor } from './effect-review.ts';
import { threadsFor } from './effect-thread.ts';
import type { ThreadRead } from './effect-thread.ts';
import type { Gathered } from './effect-gather.ts';
import { appendLedger, entryFor, patchSlot } from '@better-effect/zf-state';
import type { LedgerEntry, Receipt } from '@better-effect/zf-state';
import { ownershipGate, readOwner } from './effect-own.ts';
import { guardOf } from './effect-guard.ts';
import { intentSignOf, keptEnd, signatureOf } from './effect-applied.ts';
import { bodySigOf } from './effect-normalize.ts';
import { prepare } from './effect-prepare.ts';
import { retryLine, writeRetrying } from './effect-retry.ts';
import type { EffectDeps, EffectEnd, EffectInput, WriteJob } from './effect-types.ts';
import { readBack } from './effect-back.ts';
import { followOn } from './effect-follow.ts';
import { pushHeadProblem } from './effect-push-plan.ts';

const GUARDED_MARKERS: readonly string[] = Object.freeze([
  'verdict-approved',
  'verdict-changes-requested',
  'plan-ready',
  'tests-ready',
  'implementation-ready',
]);
const BLOCKED: readonly FailureClass[] = Object.freeze(['credentials-lost', 'permission-denied']);

export function isGuarded(effect: ResultEffect): boolean {
  if (effect.kind === 'comment') return GUARDED_MARKERS.includes(effect.marker);
  return effect.kind === 'review' || effect.kind === 'verdict-status';
}

export type Stop = { readonly end: EffectEnd } | undefined;

export function currentRun(d: EffectDeps, i: EffectInput): RunRecord {
  const slot = d.state.get().slots.find((item) => item.slot === i.slot);
  return slot?.run ?? i.run;
}

function record(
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
    }
  });
}

export function extrasOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  hadIntent: boolean,
  pullNumber: number | undefined,
  known: ThreadRead | undefined,
): Op<CheckExtras> {
  const branch = `issue-${String(i.order.issue.number)}`;
  return op('effect-extras')(async (ctx) => {
    const base = d.state.get();
    const titles =
      effect.kind === 'file-issue'
        ? await ctx.use(attempt(d.tracker.search(`"${effect.title}" in:title is:open`)))
        : undefined;
    const pull =
      effect.kind === 'open-pr' ? await ctx.use(attempt(d.tracker.openPullOf(branch))) : undefined;
    const remote =
      effect.kind === 'open-pr' ? await ctx.use(attempt(d.git.remoteHead(branch))) : undefined;
    const review = await ctx.use(reviewFor(d.tracker, effect, pullNumber));
    const threads = await ctx.use(threadsFor(d, effect, pullNumber, known));
    return {
      openTitles: titles?.kind === 'ok' ? titles.value.map((issue) => issue.title) : [],
      remoteHasBranch: remote?.kind === 'ok' ? remote.value !== undefined : false,
      branchPull: pull?.kind === 'ok' ? pull.value : undefined,
      prsOpened: base.counters.prsOpened,
      maxPrs: base.caps.maxPrs,
      hadIntent,
      login: d.login,
      review,
      threads,
    };
  });
}

export function refusalEnd(index: number, r: Refusal): EffectEnd {
  return r.fail === undefined
    ? { kind: 'refused', index, why: r.why }
    : { kind: 'failed', index, cause: r.fail, retry: undefined, stop: undefined };
}

export function gathered(d: EffectDeps, i: EffectInput): Op<Gathered | undefined> {
  return op('effect-gathered')(async (ctx) => {
    const got = await ctx.use(
      attempt(withBudget(() => gather(d, i), { budgets: d.budgets, wait: d.wait })),
    );
    return got.kind === 'ok' ? got.value : undefined;
  });
}

export function invalidEnd(
  d: EffectDeps,
  run: RunRecord,
  index: number,
  why: string,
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
}

export function failedEnd(index: number, cause: string, retry?: string): EffectEnd {
  return { kind: 'failed', index, cause, retry, stop: undefined };
}

export interface Early {
  readonly changed: boolean;
  readonly planned: PlannedVerdict | undefined;
}

export function checkStep(
  s: Step,
  g: Gathered,
  body: string,
  hadIntent: boolean,
  early?: Early,
): Op<EffectEnd | undefined> {
  return op('effect-check')(async (ctx) => {
    const pull = s.run.pull ?? g.snapshot.pull?.number;
    const moved = s.effect.kind === 'push' ? await ctx.use(pushHeadProblem(s.d, s.i)) : undefined;
    if (moved !== undefined) return { kind: 'refused', index: s.index, why: moved };
    const extras = await ctx.use(extrasOf(s.d, s.i, s.effect, hadIntent, pull, s.threads));
    const env: CheckEnv = {
      index: s.index,
      pull,
      state: s.i.order.state,
      g,
      body,
      before: s.i.result.effects.slice(0, s.index),
      all: s.i.result.effects,
      table: s.d.table,
      extras,
    };
    const verdict =
      early === undefined
        ? checkEffect(s.effect, env)
        : checkEarly(s.effect, { ...env, planned: early.planned }, early.changed);
    if (verdict === undefined) return undefined;
    return verdict.invalid
      ? ctx.use(invalidEnd(s.d, s.run, s.index, verdict.why))
      : refusalEnd(s.index, verdict);
  });
}

function usedUp(s: Step, cls: FailureClass, k: number): Op<EffectEnd> {
  const budget = s.d.budgets[cls];
  const retry = retryLine(cls, s.effect.kind, k, budget);
  return op('effect-used-up')(async (ctx) => {
    if (BLOCKED.includes(cls))
      return { kind: 'blocked', index: s.index, cause: cls, retry, stop: undefined };
    if (cls === 'rate-limited')
      return { kind: 'kept', index: s.index, cause: cls, retry, stop: undefined };
    if (cls === 'invalid-transition')
      return ctx.use(invalidEnd(s.d, s.run, s.index, `${s.effect.kind} was refused`));
    if (cls === 'stale') return failedEnd(s.index, cls, retry);
    const gate = await ctx.use(ownershipGate(s.d, s.run));
    return gate.kind === 'verified'
      ? { kind: 'blocked', index: s.index, cause: cls, retry, stop: undefined }
      : { kind: 'failed-no-write', index: s.index, cause: cls, retry, stop: undefined };
  });
}

function givenOf(s: Step): ResultEffect {
  return s.i.result.effects[s.index] ?? s.effect;
}

function writeStep(
  s: Step,
  g: Gathered,
  body: string,
  refs: LedgerRefs,
  bodySig: string | undefined,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-write-step')(async (ctx) => {
    const { d, i, index, effect } = s;
    const job = jobOf(s, g, body, refs);
    const at = isoOf(d.clock.now());
    const sig = await ctx.use(signatureOf(d, i, givenOf(s)));
    await ctx.use(
      appendLedger(d.files, i.run.runDir, {
        index,
        phase: 'intent',
        kind: effect.kind,
        at,
        receipt: {},
        sig,
        ...(bodySig === undefined ? {} : { bodySig }),
      }),
    );
    const done = await ctx.use(writeRetrying(job, `${effect.kind}-${String(index)}`));
    if (done.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: done.holderState };
    }
    if (done.kind === 'used-up') return ctx.use(usedUp(s, done.cls, done.attempts));
    await ctx.use(
      appendLedger(d.files, i.run.runDir, {
        index,
        phase: 'done',
        kind: effect.kind,
        at,
        receipt: done.receipt,
      }),
    );
    await ctx.use(record(d, i, index, done.receipt));
    await ctx.use(d.attempts.clear(i.order.issue.number, `${effect.kind}-${String(index)}`));
    await ctx.use(followOn(job, done.receipt));
    if (effect.kind === 'push') await ctx.use(d.beatNow());
    return undefined;
  });
}

function jobOf(
  s: Step,
  g: Gathered,
  body: string,
  refs: LedgerRefs,
  signed?: readonly string[],
): WriteJob {
  return {
    d: s.d,
    i: s.i,
    index: s.index,
    effect: s.effect,
    body,
    refs,
    pull: s.run.pull ?? g.snapshot.pull?.number,
    prHead: g.snapshot.pull?.headSha,
    claimAt: g.snapshot.issueComments.find((comment) => comment.id === s.run.claimCommentId)
      ?.createdAt,
    signed,
  };
}

export function landedEntry(s: Step, receipt: Receipt, fresh: boolean): Op<void, StateError> {
  return op<{ errors: StateError }>('effect-landed')(async (ctx) => {
    if (fresh) {
      await ctx.use(
        appendLedger(s.d.files, s.i.run.runDir, {
          index: s.index,
          phase: 'done',
          kind: s.effect.kind,
          at: isoOf(s.d.clock.now()),
          receipt,
        }),
      );
    }
    await ctx.use(record(s.d, s.i, s.index, receipt));
  });
}

function afterIntent(s: Step, job: WriteJob, wrote: boolean): Op<Stop | 'open', StateError> {
  return op<{ errors: StateError }>('effect-after-intent')(async (ctx) => {
    if (!wrote) return 'open';
    const signed = intentSignOf(s.ledger, s.index);
    if (signed !== undefined && signed !== (await ctx.use(signatureOf(s.d, s.i, givenOf(s))))) {
      return { end: keptEnd(s.index) };
    }
    const back = await ctx.use(attempt(readBack(job)));
    if (back.kind !== 'ok' || back.value === undefined) return 'open';
    await ctx.use(landedEntry(s, back.value, true));
    await ctx.use(followOn(job, back.value));
    return undefined;
  });
}

function guardStep(s: Step, g: Gathered, first: { guarded: boolean }): EffectEnd | undefined {
  if (!isGuarded(s.effect) || first.guarded) return undefined;
  first.guarded = true;
  const cause = guardOf(s.d, s.i, s.run, g, s.ledger);
  return cause === undefined ? undefined : failedEnd(s.index, cause);
}

export function precheck(s: Step): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-precheck')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const body = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof body !== 'string') return unresolvedEnd(s.index, body);
    const g = await ctx.use(gathered(s.d, s.i));
    if (g === undefined) return failedEnd(s.index, 'snapshot-unreadable');
    const ready = prepare(
      s.effect,
      s.i.result.effects.slice(0, s.index),
      g,
      body,
      false,
      undefined,
    );
    return ctx.use(checkStep({ ...s, effect: ready.effect }, g, ready.body, false));
  });
}

function bodySigsIn(ledger: readonly LedgerEntry[], index: number): readonly string[] {
  return ledger.flatMap((entry) =>
    entry.index === index && entry.bodySig !== undefined ? [entry.bodySig] : [],
  );
}

export function oneEffect(s: Step, first: { guarded: boolean }): Op<Stop, StateError> {
  return op<{ errors: StateError }>('effect-one')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const mine = entryFor(s.ledger, s.index);
    if (mine.done !== undefined) {
      await ctx.use(landedEntry(s, mine.done.receipt, false));
      return undefined;
    }
    const raw = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof raw !== 'string') return { end: unresolvedEnd(s.index, raw) };
    const g = await ctx.use(gathered(s.d, s.i));
    if (g === undefined) return { end: failedEnd(s.index, 'snapshot-unreadable') };
    const guarded = guardStep(s, g, first);
    if (guarded !== undefined) return { end: guarded };
    const before = s.i.result.effects.slice(0, s.index);
    const prepared = prepare(s.effect, before, g, raw, false, undefined);
    const { body } = prepared;
    const t: Step = { ...s, effect: prepared.effect };
    const signed = [bodySigOf(raw), bodySigOf(body), ...bodySigsIn(s.ledger, s.index)];
    const job = jobOf(t, g, body, refs, signed);
    const resumed = await ctx.use(afterIntent(s, job, mine.intent));
    if (resumed !== 'open') return resumed;
    if (prepared.notes.length > 0) {
      s.d.log.event({
        slot: s.i.slot,
        event: 'effect-normalized',
        detail: { index: s.index, replaced: [...prepared.notes] },
      });
    }
    const ended =
      (await ctx.use(checkStep(t, g, body, mine.intent))) ??
      (await ctx.use(writeStep(t, g, body, refs, prepared.bodySig)));
    return ended === undefined ? undefined : { end: ended };
  });
}
