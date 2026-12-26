import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Gate } from '@better-effect/zf-effects';
import { retriedRemote } from '@better-effect/zf-gates';
import { attempt } from '@better-effect/zf-model';
import type { ExecError, ResultEffect, StateError } from '@better-effect/zf-model';
import { freshItem, ranOf } from '@better-effect/zf-ports';
import type { ExecOutput, GitPort, IssueTrackerPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { PLAN_PROOF_PATCH, planProofInputs } from '@better-effect/zf-work-order';
import type { PlanRefreshAsk, PlanRefreshed, RefreshPlan } from '@better-effect/zf-work-order';
import { toolRefreshOf, unread } from './plan-refresh-read.ts';
import type { ToolRefresh } from './plan-refresh-read.ts';
import { PLAN_REFRESH_FILE, refreshRecordOf } from './plan-refresh-record.ts';
import type { RefreshRecord } from './plan-refresh-record.ts';

export const PLAN_DRIFT_BODY = 'bodies/plan-drift.md';
const PLAN_COPY = 'logs/plan-refresh.md';
const PROOF_COPY = 'logs/plan-refresh.patch';
const MAIN_REF = 'origin/main';
const STEP = 'return-a-plan-with-a-moved-base';
const SHA_LENGTH = 12;
const NAMED_FILES = 5;
const LISTED_FILES = 50;
const RETURNED =
  'The runner compared the plan with main before the review. No model read the plan.';

export interface PlanRefreshPorts {
  readonly files: RunFiles;
  readonly git: Pick<GitPort, 'fetch' | 'treeCommit'>;
  readonly tracker: Pick<IssueTrackerPort, 'issue' | 'comments' | 'editIssueBody'>;
  readonly log: Log;
  readonly baseReturns: number;
  readonly aborted: () => boolean;
  readonly check: (file: string, more: readonly string[]) => Op<ExecOutput, ExecError>;
  readonly owner: () => Op<Gate>;
}

type RealDrift = Extract<ToolRefresh, { readonly case: 'real' }>;
type Mechanical = Extract<ToolRefresh, { readonly case: 'mechanical' }>;
type Proof =
  | { readonly kind: 'words'; readonly words: readonly string[] }
  | { readonly kind: 'unread'; readonly why: string };

function short(sha: string): string {
  return sha.slice(0, SHA_LENGTH);
}

function proofOf(p: PlanRefreshPorts, ask: PlanRefreshAsk): Op<Proof, StateError> {
  return op<{ errors: StateError }>('plan-refresh-proof')(async (ctx) => {
    const { claimed, markers } = ask;
    const { runDir, runId } = claimed;
    const inputs = await ctx.use(
      planProofInputs({ files: p.files, runDir, runId }, 'plan-review', markers),
    );
    const patch = inputs.find((file) => file.name === PLAN_PROOF_PATCH)?.text;
    if (patch === undefined) return { kind: 'words', words: [] };
    const applied = await ctx.use(
      attempt(p.git.treeCommit({ ours: MAIN_REF, patch, message: 'plan proof on main' })),
    );
    if (applied.kind === 'failed') {
      return { kind: 'unread', why: `the proof patch was not tried: ${applied.error.message}` };
    }
    const file = path.join(runDir, PROOF_COPY);
    await ctx.use(p.files.writeText(file, patch));
    const state = applied.value.kind === 'made' ? 'applies' : 'broken';
    return { kind: 'words', words: ['--proof', file, '--proof-state', state] };
  });
}

function compared(p: PlanRefreshPorts, ask: PlanRefreshAsk): Op<ToolRefresh, StateError> {
  return op<{ errors: StateError }>('plan-refresh-compared')(async (ctx) => {
    const fetched = await ctx.use(retriedRemote({}, () => p.git.fetch()));
    if (fetched.kind === 'failed') return unread(`git fetch: ${fetched.error.message}`);
    const proof = await ctx.use(proofOf(p, ask));
    if (proof.kind === 'unread') return unread(proof.why);
    const file = path.join(ask.claimed.runDir, PLAN_COPY);
    await ctx.use(p.files.writeText(file, ask.body));
    const ran = await ctx.use(ranOf(p.check(file, ['--refresh', 'on', ...proof.words])));
    return ran.kind === 'error'
      ? unread(ran.text)
      : toolRefreshOf(ran.output.code, ran.output.stdout);
  });
}

type Written = { readonly kind: 'written' } | { readonly kind: 'not'; readonly why: string };

function written(p: PlanRefreshPorts, ask: PlanRefreshAsk, body: string): Op<Written> {
  return op('plan-refresh-written')(async (ctx) => {
    const n = ask.claimed.issue;
    const gate = await ctx.use(p.owner());
    if (gate.kind !== 'verified') return { kind: 'not', why: `the claim is ${gate.kind}` };
    const before = await ctx.use(attempt(freshItem(p.tracker, n)));
    if (before.kind === 'failed') return { kind: 'not', why: before.error.class };
    if (before.value.issue.body !== ask.body)
      return { kind: 'not', why: 'the plan changed meanwhile' };
    if (p.aborted()) return { kind: 'not', why: 'the runner stops' };
    const sent = await ctx.use(attempt(p.tracker.editIssueBody(n, body)));
    if (sent.kind === 'ok') return { kind: 'written' };
    const after = await ctx.use(attempt(freshItem(p.tracker, n)));
    return after.kind === 'ok' && after.value.issue.body === body
      ? { kind: 'written' }
      : { kind: 'not', why: sent.error.class };
  });
}

function fileOf(ask: PlanRefreshAsk): string {
  return path.join(ask.claimed.runDir, PLAN_REFRESH_FILE);
}

function noted(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  record: RefreshRecord,
  why?: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('plan-refresh-noted')(async (ctx) => {
    const { runId, slot, issue } = ask.claimed;
    p.log.event({
      slot,
      runId,
      event: 'plan-refresh',
      detail: { issue, case: record.case, line: record.line, why: why ?? null },
    });
    await ctx.use(p.files.writeText(fileOf(ask), JSON.stringify(record)));
  });
}

function namedOf(files: readonly string[]): string {
  const more = files.length - NAMED_FILES;
  const named = files.slice(0, NAMED_FILES).map((file) => `\`${file}\``);
  return [...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(', ');
}

function listedOf(lines: readonly string[]): readonly string[] {
  const more = lines.length - LISTED_FILES;
  return [
    ...lines.slice(0, LISTED_FILES).map((line) => `- ${line}`),
    ...(more > 0 ? [`- and ${String(more)} more`] : []),
  ];
}

function reportOf(line: string, lines: readonly string[] = []): string {
  return [`# The plan and the newest main`, '', `${line}.`, '', ...listedOf(lines), ''].join('\n');
}

function returnsOf(ask: PlanRefreshAsk): number {
  return ask.markers.filter((marker) => marker.key === 'plan-gap' && marker.body.includes(RETURNED))
    .length;
}

function driftBody(drift: RealDrift): string {
  const { base, main, files, details } = drift;
  return [
    `PLAN GAP: ${namedOf(files)} — main changed after the plan base, so the plan must be made for the newest main`,
    '',
    `${RETURNED} The plan base is ${base}. The sha of main is ${main}.`,
    '',
    ...listedOf(details),
    '',
  ].join('\n');
}

const RETURN_EFFECTS: readonly ResultEffect[] = Object.freeze([
  Object.freeze({
    kind: 'comment',
    on: 'issue',
    marker: 'plan-gap',
    bodyFile: PLAN_DRIFT_BODY,
  } as const),
  Object.freeze({
    kind: 'swap-state-label',
    from: 'plan-review',
    to: 'plan',
    row: 'plan-base-moved',
  } as const),
]);

function capped(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  drift: RealDrift,
): Op<PlanRefreshed, StateError> {
  return op<{ errors: StateError }>('plan-refresh-capped')(async (ctx) => {
    const line = `the review runs on the plan as it is, because the plan went back ${String(returnsOf(ask))} times for a moved base and the limit is ${String(p.baseReturns)}. Main changed ${namedOf(drift.files)}`;
    await ctx.use(noted(p, ask, { case: 'real drift', line }));
    return { kind: 'kept', report: reportOf(line, drift.details) };
  });
}

function returned(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  drift: RealDrift,
): Op<PlanRefreshed, StateError> {
  return op<{ errors: StateError }>('plan-refresh-returned')(async (ctx) => {
    if (returnsOf(ask) >= p.baseReturns) return ctx.use(capped(p, ask, drift));
    await ctx.use(
      p.files.writeText(path.join(ask.claimed.runDir, PLAN_DRIFT_BODY), driftBody(drift)),
    );
    const line = `the runner returned the plan, because main changed ${namedOf(drift.files)}`;
    await ctx.use(noted(p, ask, { case: 'real drift', line }));
    return {
      kind: 'returned',
      result: {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        effects: RETURN_EFFECTS,
        routeLine: line,
        step: STEP,
        summary: `no model turn: ${line}`,
      },
    };
  });
}

function moved(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  drift: Mechanical,
): Op<PlanRefreshed, StateError> {
  return op<{ errors: StateError }>('plan-refresh-moved')(async (ctx) => {
    const { body, base, main, notes } = drift;
    const span = `from ${short(base)} to ${short(main)}`;
    const line = `the runner moved the plan ${span}`;
    const report = reportOf(line, notes);
    const intent = { case: 'mechanical drift', line, to: main, report } as const;
    await ctx.use(p.files.writeText(fileOf(ask), JSON.stringify(intent)));
    const write = await ctx.use(written(p, ask, body));
    if (write.kind === 'not') {
      const kept = `the runner did not move the plan ${span}: ${write.why}`;
      await ctx.use(noted(p, ask, { case: 'mechanical drift', line: kept }));
      return { kind: 'kept', report: reportOf(kept, notes) };
    }
    await ctx.use(noted(p, ask, intent));
    return { kind: 'moved', body, report };
  });
}

function held(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  span: { readonly base: string; readonly main: string },
): Op<PlanRefreshed, StateError> {
  return op<{ errors: StateError }>('plan-refresh-held')(async (ctx) => {
    const earlier = refreshRecordOf(await ctx.use(p.files.readText(fileOf(ask))));
    if (earlier?.to === span.base) {
      await ctx.use(noted(p, ask, earlier));
      return { kind: 'kept', report: earlier.report ?? reportOf(earlier.line) };
    }
    const line = `the plan base ${short(span.base)} holds on main ${short(span.main)}`;
    await ctx.use(noted(p, ask, { case: 'no drift', line }));
    return { kind: 'kept', report: reportOf(line) };
  });
}

function unchecked(
  p: PlanRefreshPorts,
  ask: PlanRefreshAsk,
  why: string,
): Op<PlanRefreshed, StateError> {
  return op<{ errors: StateError }>('plan-refresh-unchecked')(async (ctx) => {
    const line = 'the check gave no verdict, and the log of the runner has the reason';
    await ctx.use(noted(p, ask, { case: 'not checked', line }, why));
    return { kind: 'kept', report: reportOf(line) };
  });
}

export function planRefreshOf(p: PlanRefreshPorts): RefreshPlan {
  return (ask) =>
    op<{ errors: StateError }>('plan-refresh')(async (ctx) => {
      const found = await ctx.use(compared(p, ask));
      if (p.aborted()) return { kind: 'kept', report: reportOf('the runner stops') };
      switch (found.case) {
        case 'none':
          return ctx.use(held(p, ask, found));
        case 'unread':
          return ctx.use(unchecked(p, ask, found.why));
        case 'mechanical':
          return ctx.use(moved(p, ask, found));
        case 'real':
          return ctx.use(returned(p, ask, found));
        default:
          return found satisfies never;
      }
    });
}
