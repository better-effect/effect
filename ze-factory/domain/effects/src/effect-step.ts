import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, isoOf, PUSH_CONTENT_REFUSED, timedBy, withBudget } from '@better-effect/zf-model';
import type { ResultEffect, StateError, FailureClass, RunRecord } from '@better-effect/zf-model';
import { checkEarly, checkEffect } from './effect-check.ts';
import type { CheckEnv, PlannedVerdict, Refusal } from './effect-check.ts';
import { bodyOf, refsOf, unresolvedEnd } from './effect-body.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import { gather } from './effect-gather.ts';
import type { ThreadRead } from './effect-thread.ts';
import { extrasOf } from './effect-extras.ts';
import type { Gathered } from './effect-gather.ts';
import type { Landed } from './effect-known.ts';
import { isUnreadable, unreadableEnd } from './effect-unreadable.ts';
import type { Unreadable } from './effect-unreadable.ts';
import { entryFor, patchSlot } from '@better-effect/zf-state';
import { appendLedger, dropIntent } from './ledger-safe.ts';
import type { LedgerEntry, Receipt } from '@better-effect/zf-state';
import { ownershipGate, readOwner, unknownCauseOf } from './effect-own.ts';
import { guardOf } from './effect-guard.ts';
import { intentSignOf, keptEnd, signatureOf } from './effect-applied.ts';
import { bodySigOf } from './effect-normalize.ts';
import { prepare } from './effect-prepare.ts';
import { detailOf } from './effect-detail.ts';
import { pairProblem, rerunHeadOf } from './effect-failed-check.ts';
import { retryLine, writeRetrying } from './effect-retry.ts';
import type { Backed, EffectDeps, EffectEnd, EffectInput, WriteJob } from './effect-types.ts';
import { isFinalStale, lookBack, staleOnce } from './effect-look-back.ts';
import type { Unread } from './effect-look-back.ts';
import { followOn } from './effect-follow.ts';
import { withParent } from './effect-link.ts';
import { pushProblem } from './effect-push-plan.ts';
import { swapLanded } from './effect-write.ts';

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
      d.log.event({
        slot: i.slot,
        runId: i.run.runId,
        event: 'pr-opened',
        detail: { pull: receipt.pull ?? null },
      });
    }
  });
}

function claimAtOf(g: Gathered, run: RunRecord): string | undefined {
  return g.snapshot.issueComments.find((comment) => comment.id === run.claimCommentId)?.createdAt;
}

export function refusalEnd(index: number, r: Refusal): EffectEnd {
  return r.fail === undefined
    ? { kind: 'refused', index, why: r.why }
    : { kind: 'failed', index, cause: r.fail, retry: undefined, stop: undefined };
}

export function gathered(d: EffectDeps, i: EffectInput): Op<Gathered | Unreadable> {
  return op('effect-gathered')(async (ctx) => {
    const got = await ctx.use(
      timedBy(
        d.meter,
        'effects:gather',
        attempt(withBudget(() => gather(d, i), { budgets: d.budgets, wait: d.wait })),
      ),
    );
    if (got.kind === 'ok') return got.value;
    const { error } = got;
    return {
      unreadable: error.class,
      detail: detailOf(error),
      retryAfterMs: error.retryAfterMs,
    };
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

export interface FirstRun {
  guarded: boolean;
  landed?: Landed | undefined;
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

export interface Prechecked {
  readonly end: EffectEnd | undefined;
  readonly g: Gathered | undefined;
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
    const unfit = s.effect.kind === 'push' ? await ctx.use(pushProblem(s.d, s.i, g)) : undefined;
    if (unfit !== undefined) return refusalEnd(s.index, unfit);
    const extras = await ctx.use(
      extrasOf(s.d, s.i, s.effect, {
        hadIntent,
        pullNumber: pull,
        known: s.threads,
        claimAt: claimAtOf(g, s.run),
      }),
    );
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

function detailed(detail: string | undefined): { readonly detail?: string } {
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

function usedUp(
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

export function unreadEnd(s: Step, read: Unread): EffectEnd {
  if (isFinalStale(s.effect, read.unreadable)) {
    return { ...failedEnd(s.index, 'stale'), ...detailed(read.detail) };
  }
  const end = unreadableEnd(s.d, s.index, read, true);
  if (end.kind !== 'kept') return end;
  const budget = s.d.budgets[read.unreadable];
  const retry = retryLine(read.unreadable, 'read-back', budget, budget);
  return { ...end, cause: read.unreadable, retry };
}

function gatheredFor(s: Step): Op<Gathered | Unreadable> {
  return gathered(s.effect.kind === 'rerun-verdict' ? staleOnce(s.d) : s.d, s.i);
}

function unreadStep(s: Step, read: Unreadable): EffectEnd {
  return isFinalStale(s.effect, read.unreadable)
    ? { ...failedEnd(s.index, 'stale'), ...detailed(read.detail) }
    : unreadableEnd(s.d, s.index, read, true);
}

function contentBlocked(s: Step, why: string): Op<EffectEnd> {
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
    await ctx.use(attempt(s.d.tracker.addLabel(issue, 'wait:owner')));
    return { kind: 'blocked', index: s.index, cause, retry: undefined, stop: undefined };
  });
}

function givenOf(s: Step): ResultEffect {
  return s.i.result.effects[s.index] ?? s.effect;
}

function intentReceiptOf(s: Step, prHead: string | undefined): Receipt {
  if (s.effect.kind === 'verdict-status') return prHead === undefined ? {} : { head: prHead };
  const plan = s.i.push;
  return s.effect.kind === 'push' && plan?.kind === 'gated' ? { head: plan.sha } : {};
}

function writeStep(
  s: Step,
  g: Gathered,
  body: string,
  refs: LedgerRefs,
  bodySig: string | undefined,
  first: FirstRun,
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
        receipt: intentReceiptOf(s, job.prHead),
        sig,
        ...(bodySig === undefined ? {} : { bodySig }),
      }),
    );
    const done = await ctx.use(
      timedBy(
        d.meter,
        `effects:${String(index)}:${effect.kind}`,
        writeRetrying(job, `${effect.kind}-${String(index)}`),
      ),
    );
    if (done.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: done.holderState };
    }
    if (done.kind === 'unowned') {
      const cause = done.cause;
      if (done.unwritten === true) {
        await ctx.use(dropIntent(d.files, i.run.runDir, index, 'newest'));
      }
      return { kind: 'failed-no-write', index, cause, retry: undefined, stop: undefined };
    }
    if (done.kind === 'defect') return failedEnd(index, done.cause);
    if (done.kind === 'content-refused') return ctx.use(contentBlocked(s, done.why));
    if (done.kind === 'used-up') return ctx.use(usedUp(s, done));
    if (done.kind === 'unread') return unreadEnd(s, done);
    const receipt = withParent(effect, done.receipt);
    await ctx.use(
      appendLedger(d.files, i.run.runDir, {
        index,
        phase: 'done',
        kind: effect.kind,
        at: isoOf(d.clock.now()),
        receipt,
      }),
    );
    await ctx.use(record(d, i, index, receipt));
    await ctx.use(d.attempts.clear(i.order.issue.number, `${effect.kind}-${String(index)}`));
    await ctx.use(timedBy(d.meter, 'effects:follow', followOn(job, receipt)));
    if (effect.kind === 'push') await ctx.use(timedBy(d.meter, 'effects:beat', d.beatNow()));
    first.landed = { body, receipt, author: d.login, at: d.clock.now() };
    return undefined;
  });
}

export function jobOf(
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
    rerunHead: rerunHeadOf(g.markers, s.i.result.effects.slice(0, s.index), s.ledger),
    claimAt: claimAtOf(g, s.run),
    signed,
    backed: s.backed,
    swept: s.swept === true,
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

export function changedIntent(s: Step): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-changed-intent')(async (ctx) => {
    const signed = intentSignOf(s.ledger, s.index);
    if (signed === undefined) return undefined;
    const same = signed === (await ctx.use(signatureOf(s.d, s.i, givenOf(s))));
    return same ? undefined : keptEnd(s.index);
  });
}

function afterIntent(s: Step, job: WriteJob, wrote: boolean): Op<Stop | 'open', StateError> {
  return op<{ errors: StateError }>('effect-after-intent')(async (ctx) => {
    if (!wrote) return 'open';
    const changed = await ctx.use(changedIntent(s));
    if (changed !== undefined) return { end: changed };
    const looked = await ctx.use(lookBack(job));
    if (looked.kind === 'unread') return { end: unreadEnd(s, looked) };
    if (looked.receipt === undefined) return 'open';
    const receipt = withParent(s.effect, looked.receipt);
    await ctx.use(landedEntry(s, receipt, true));
    await ctx.use(followOn(job, receipt));
    return undefined;
  });
}

function swapUnswept(s: Step, g: Gathered, wrote: boolean): boolean {
  const { effect } = s;
  if (!wrote || effect.kind !== 'swap-state-label') return false;
  return swapLanded(g.facts.labels, effect);
}

export function pairEnd(s: Step, g: Gathered): EffectEnd | undefined {
  const why = pairProblem(g, s.i.result.effects.slice(0, s.index), s.ledger);
  return why === undefined ? undefined : { ...failedEnd(s.index, 'stale'), ...detailed(why) };
}

function guardStep(s: Step, g: Gathered, first: FirstRun): EffectEnd | undefined {
  if (s.effect.kind === 'rerun-verdict') return pairEnd(s, g);
  if (!isGuarded(s.effect) || first.guarded) return undefined;
  first.guarded = true;
  const cause = guardOf(s.d, s.i, s.run, g, s.ledger);
  return cause === undefined ? undefined : failedEnd(s.index, cause);
}

export function precheck(s: Step): Op<Prechecked, StateError> {
  return op<{ errors: StateError }>('effect-precheck')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const body = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof body !== 'string') return { end: unresolvedEnd(s.index, body), g: undefined };
    const g = s.known ?? (await ctx.use(gathered(s.d, s.i)));
    if (isUnreadable(g)) return { end: unreadableEnd(s.d, s.index, g, true), g: undefined };
    const ready = prepare(
      s.effect,
      s.i.result.effects.slice(0, s.index),
      g,
      body,
      false,
      undefined,
    );
    const end = await ctx.use(checkStep({ ...s, effect: ready.effect }, g, ready.body, false));
    return { end, g };
  });
}

function bodySigsIn(ledger: readonly LedgerEntry[], index: number): readonly string[] {
  return ledger.flatMap((entry) =>
    entry.index === index && entry.bodySig !== undefined ? [entry.bodySig] : [],
  );
}

function checkUnlessSwept(
  s: Step,
  g: Gathered,
  body: string,
  hadIntent: boolean,
): Op<EffectEnd | undefined> {
  return s.swept === true
    ? op('effect-check-swept')(async () => Promise.resolve(undefined))
    : checkStep(s, g, body, hadIntent);
}

export function oneEffect(s: Step, first: FirstRun): Op<Stop, StateError> {
  return op<{ errors: StateError }>('effect-one')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const mine = entryFor(s.ledger, s.index);
    if (mine.done !== undefined) {
      await ctx.use(landedEntry(s, mine.done.receipt, false));
      return undefined;
    }
    const raw = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof raw !== 'string') return { end: unresolvedEnd(s.index, raw) };
    const g = s.known ?? (await ctx.use(gatheredFor(s)));
    if (isUnreadable(g)) return { end: unreadStep(s, g) };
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
    const swept = swapUnswept(t, g, mine.intent);
    const checked = await ctx.use(checkUnlessSwept({ ...t, swept }, g, body, mine.intent));
    const ended =
      checked ??
      (await ctx.use(writeStep({ ...t, swept }, g, body, refs, prepared.bodySig, first)));
    return ended === undefined ? undefined : { end: ended };
  });
}
