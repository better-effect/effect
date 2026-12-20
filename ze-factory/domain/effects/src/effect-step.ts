import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { ResultEffect } from '@better-effect/zf-model/internal/documents.ts';
import { checkEffect } from './effect-check.ts';
import type { CheckEnv, CheckExtras, Refusal } from './effect-check.ts';
import { resolvePlaceholders } from './effect-placeholders.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import { gather } from './effect-gather.ts';
import { reviewFor } from './effect-review.ts';
import type { Gathered } from './effect-gather.ts';
import { appendLedger, entryFor } from '@better-effect/zf-state/internal/effect-ledger.ts';
import type { LedgerEntry, Receipt } from '@better-effect/zf-state/internal/effect-ledger.ts';
import { ownershipGate, readOwner } from './effect-own.ts';
import { guardOf } from './effect-guard.ts';
import { retryLine, writeRetrying } from './effect-retry.ts';
import { resolvedPathOf } from '@better-effect/zf-work-order/internal/result.ts';
import type { EffectDeps, EffectEnd, EffectInput, WriteJob } from './effect-types.ts';
import { readBack } from './effect-back.ts';

import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { isoOf } from '@better-effect/zf-model/internal/model.ts';
import type { FailureClass, RunRecord } from '@better-effect/zf-model/internal/model.ts';
import { withBudget } from '@better-effect/zf-model/internal/retry-budget.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';

const GUARDED_MARKERS: readonly string[] = Object.freeze([
  'verdict-approved',
  'verdict-changes-requested',
  'plan-ready',
  'tests-ready',
  'implementation-ready',
]);
const BODY_OF: Readonly<Partial<Record<ResultEffect['kind'], 'bodyFile' | 'file'>>> = Object.freeze(
  {
    comment: 'bodyFile',
    'edit-issue-body': 'bodyFile',
    'edit-pr-body': 'bodyFile',
    'open-pr': 'bodyFile',
    'file-issue': 'bodyFile',
    review: 'file',
  },
);
const BLOCKED: readonly FailureClass[] = Object.freeze(['credentials-lost', 'permission-denied']);

export function isGuarded(effect: ResultEffect): boolean {
  if (effect.kind === 'comment') return GUARDED_MARKERS.includes(effect.marker);
  return effect.kind === 'review' || effect.kind === 'verdict-status';
}

export type Stop = { readonly end: EffectEnd } | undefined;

function refsOf(ledger: readonly LedgerEntry[]): LedgerRefs {
  const issues = new Map<string, number>();
  const urls = new Map<number, string>();
  for (const entry of ledger.filter((item) => item.phase === 'done')) {
    const { key, issue, url } = entry.receipt;
    if (key !== undefined && issue !== undefined) issues.set(key, issue);
    if (url !== undefined) urls.set(entry.index, url);
  }
  return { issues, urls };
}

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

function bodyNameOf(effect: ResultEffect): string | undefined {
  if (BODY_OF[effect.kind] === undefined) return undefined;
  if ('bodyFile' in effect) return effect.bodyFile;
  return 'file' in effect ? effect.file : undefined;
}

function bodyOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  refs: LedgerRefs,
): Op<
  string | { readonly unresolved: readonly string[] } | { readonly missing: string },
  StateError
> {
  const name = bodyNameOf(effect);
  return op<{ errors: StateError }>('effect-body')(async (ctx) => {
    if (name === undefined) return '';
    const inside = path.relative(i.run.runDir, resolvedPathOf(i.run.runDir, name));
    const found = await ctx.use(d.files.read(i.run.runDir, inside));
    if (found === undefined) return { missing: name };
    const resolved = resolvePlaceholders(found, refs);
    return 'text' in resolved ? resolved.text : { unresolved: resolved.unresolved };
  });
}

function extrasOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  hadIntent: boolean,
  pullNumber: number | undefined,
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
    return {
      openTitles: titles?.kind === 'ok' ? titles.value.map((issue) => issue.title) : [],
      remoteHasBranch: remote?.kind === 'ok' ? remote.value !== undefined : false,
      branchPull: pull?.kind === 'ok' ? pull.value : undefined,
      prsOpened: base.counters.prsOpened,
      maxPrs: base.caps.maxPrs,
      hadIntent,
      login: d.login,
      review,
    };
  });
}

function refusalEnd(index: number, r: Refusal): EffectEnd {
  return r.fail === undefined
    ? { kind: 'refused', index, why: r.why }
    : { kind: 'failed', index, cause: r.fail, retry: undefined, stop: undefined };
}

function gathered(d: EffectDeps, i: EffectInput): Op<Gathered | undefined> {
  return op('effect-gathered')(async (ctx) => {
    const got = await ctx.use(
      attempt(withBudget(() => gather(d, i), { budgets: d.budgets, wait: d.wait })),
    );
    return got.kind === 'ok' ? got.value : undefined;
  });
}

function invalidEnd(d: EffectDeps, run: RunRecord, index: number, why: string): Op<EffectEnd> {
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
}

export function failedEnd(index: number, cause: string, retry?: string): EffectEnd {
  return { kind: 'failed', index, cause, retry, stop: undefined };
}

function checkStep(
  s: Step,
  g: Gathered,
  body: string,
  hadIntent: boolean,
): Op<EffectEnd | undefined> {
  return op('effect-check')(async (ctx) => {
    const extras = await ctx.use(
      extrasOf(s.d, s.i, s.effect, hadIntent, s.run.pull ?? g.snapshot.pull?.number),
    );
    const env: CheckEnv = {
      index: s.index,
      state: s.i.order.state,
      g,
      body,
      before: s.i.result.effects.slice(0, s.index),
      table: s.d.table,
      extras,
    };
    const verdict = checkEffect(s.effect, env);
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

function writeStep(
  s: Step,
  g: Gathered,
  body: string,
  refs: LedgerRefs,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-write-step')(async (ctx) => {
    const { d, i, index, effect } = s;
    const job: WriteJob = {
      d,
      i,
      index,
      effect,
      body,
      refs,
      pull: s.run.pull ?? g.snapshot.pull?.number,
      prHead: g.snapshot.pull?.headSha,
    };
    const at = isoOf(d.clock.now());
    await ctx.use(
      appendLedger(d.files, i.run.runDir, {
        index,
        phase: 'intent',
        kind: effect.kind,
        at,
        receipt: {},
      }),
    );
    const done = await ctx.use(writeRetrying(job, `${effect.kind}-${String(index)}`));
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
    if (effect.kind === 'push') await ctx.use(d.beatNow());
    return undefined;
  });
}

function jobOf(s: Step, g: Gathered, body: string, refs: LedgerRefs): WriteJob {
  return {
    d: s.d,
    i: s.i,
    index: s.index,
    effect: s.effect,
    body,
    refs,
    pull: s.run.pull ?? g.snapshot.pull?.number,
    prHead: g.snapshot.pull?.headSha,
  };
}

function landedEntry(s: Step, receipt: Receipt, fresh: boolean): Op<void, StateError> {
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

function afterIntent(s: Step, job: WriteJob): Op<boolean, StateError> {
  return op<{ errors: StateError }>('effect-after-intent')(async (ctx) => {
    const back = await ctx.use(attempt(readBack(job)));
    if (back.kind !== 'ok' || back.value === undefined) return false;
    await ctx.use(landedEntry(s, back.value, true));
    return true;
  });
}

function guardStep(s: Step, g: Gathered, first: { guarded: boolean }): EffectEnd | undefined {
  if (!isGuarded(s.effect) || first.guarded) return undefined;
  first.guarded = true;
  const cause = guardOf(s.d, s.i, s.run, g);
  return cause === undefined ? undefined : failedEnd(s.index, cause);
}

function unresolvedEnd(
  index: number,
  body: { readonly unresolved: readonly string[] } | { readonly missing: string },
): EffectEnd {
  return {
    kind: 'refused',
    index,
    why:
      'missing' in body
        ? `${body.missing} does not exist in the run folder`
        : `unresolved placeholders ${body.unresolved.join(' ')}`,
  };
}

export function precheck(s: Step): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-precheck')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const body = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof body !== 'string') return unresolvedEnd(s.index, body);
    const g = await ctx.use(gathered(s.d, s.i));
    if (g === undefined) return failedEnd(s.index, 'snapshot-unreadable');
    return ctx.use(checkStep(s, g, body, false));
  });
}

export function oneEffect(s: Step, first: { guarded: boolean }): Op<Stop, StateError> {
  return op<{ errors: StateError }>('effect-one')(async (ctx) => {
    const refs = refsOf(s.ledger);
    const mine = entryFor(s.ledger, s.index);
    if (mine.done !== undefined) {
      await ctx.use(landedEntry(s, mine.done.receipt, false));
      return undefined;
    }
    const body = await ctx.use(bodyOf(s.d, s.i, s.effect, refs));
    if (typeof body !== 'string') return { end: unresolvedEnd(s.index, body) };
    const g = await ctx.use(gathered(s.d, s.i));
    if (g === undefined) return { end: failedEnd(s.index, 'snapshot-unreadable') };
    const guarded = guardStep(s, g, first);
    if (guarded !== undefined) return { end: guarded };
    const job = jobOf(s, g, body, refs);
    if (mine.intent && (await ctx.use(afterIntent(s, job)))) return undefined;
    const ended =
      (await ctx.use(checkStep(s, g, body, mine.intent))) ??
      (await ctx.use(writeStep(s, g, body, refs)));
    return ended === undefined ? undefined : { end: ended };
  });
}
