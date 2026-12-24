import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { readLedger } from '@better-effect/zf-effects';
import { planBaseGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep } from '@better-effect/zf-gates';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export const PLAN_BODY_LIMIT = 65_536;
export const SAVED_BODY = 'inputs/issue.md';
const BYTES_PER_CHARACTER = 4;
const SAVED_HEADER_ROOM = 4096;
export const SAVED_BODY_LIMIT = PLAN_BODY_LIMIT * BYTES_PER_CHARACTER + SAVED_HEADER_ROOM;
const HANDOFF_ROW = 'plan-handoff';
const BASE_LINE: Readonly<RegExp> = Object.freeze(
  /^(\s*(?:[-*]\s*)?(?:\*\*)?Base:(?:\*\*)?\s*`?)([0-9a-f]{7,40})(?![0-9a-f])/u,
);
const MEASURED: Readonly<RegExp> = Object.freeze(/measured on/iu);
export const BASE_MOVED_EVENT = 'plan-base-moved';

export interface PlanGate {
  readonly bodyName: string | undefined;
}

export function planGateWanted(
  order: Pick<WorkOrder, 'state'>,
  result: Pick<ResultFile, 'effects'>,
  effectsDone: number,
): PlanGate | undefined {
  if (order.state !== 'plan') return undefined;
  const at = result.effects.findIndex(
    (effect) => effect.kind === 'swap-state-label' && effect.row === HANDOFF_ROW,
  );
  if (at === -1 || at < effectsDone) return undefined;
  const edits = result.effects.filter((effect) => effect.kind === 'edit-issue-body');
  const last = edits.at(-1);
  return { bodyName: last?.kind === 'edit-issue-body' ? last.bodyFile : undefined };
}

function followUp(what: string): GateStep {
  return { kind: 'follow-up', gate: 'plan-base', findings: [{ what, logs: [], exit: undefined }] };
}

function unreadable(
  name: string,
  limit: number,
  why: 'missing' | 'link' | 'not-regular' | 'too-large' | 'outside',
) {
  return why === 'missing'
    ? followUp(`The body file ${name} is missing in the run folder.`)
    : followUp(
        `The body file ${name} is not a regular file in the run folder of at most ${String(limit)} bytes.`,
      );
}

export function planBaseOf(text: string): string | undefined {
  for (const line of text.split('\n')) {
    const found = BASE_LINE.exec(line);
    if (found?.[2] !== undefined) return found[2];
  }
  return undefined;
}

function movedLine(line: string, sha: string): string {
  const from = BASE_LINE.exec(line)?.[2] ?? '';
  const next = line.replace(BASE_LINE, (_all, lead: string) => `${lead}${sha}`);
  if (MEASURED.test(line)) return next;
  const end = next.endsWith('\r') ? '\r' : '';
  const kept = end === '' ? next : next.slice(0, -1);
  return `${kept} (measured on ${from}; the runner moved the Base: no listed file changed on main)${end}`;
}

export function withPlanBase(text: string, sha: string): string {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => BASE_LINE.test(line));
  return lines.map((line, index) => (index === at ? movedLine(line, sha) : line)).join('\n');
}

function rewritable(
  a: ActInput,
  held: Held,
  wanted: PlanGate,
  next: string,
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('finish-plan-base-rewritable')(async (ctx) => {
    const at = a.result.effects.findLastIndex((effect) => effect.kind === 'edit-issue-body');
    const open =
      wanted.bodyName !== undefined &&
      at >= held.run.effectsDone &&
      Buffer.byteLength(next, 'utf8') <= PLAN_BODY_LIMIT;
    if (!open) return false;
    const ledger = await ctx.use(readLedger(a.d.files, held.run.runDir));
    return !ledger.some((entry) => entry.index === at);
  });
}

function baseFollowed(
  a: ActInput,
  held: Held,
  input: { readonly wanted: PlanGate; readonly text: string; readonly main: string },
): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-plan-base-moved')(async (ctx) => {
    const { wanted, text, main } = input;
    const base = planBaseOf(text);
    if (base === undefined || main.startsWith(base)) return;
    const next = withPlanBase(text, main);
    const rewritten = await ctx.use(rewritable(a, held, wanted, next));
    if (rewritten && wanted.bodyName !== undefined) {
      const file = path.join(held.run.runDir, wanted.bodyName);
      await ctx.use(a.d.files.write(path.dirname(file), path.basename(file), next));
    }
    a.d.log.event({
      slot: held.slot.slot,
      event: BASE_MOVED_EVENT,
      detail: {
        issue: held.run.issue,
        from: base,
        main,
        rewritten,
        note: `base moved, listed files unchanged, checked at ${main}`,
      },
    });
  });
}

export function planBaseStep(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  wanted: PlanGate,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-base')(async (ctx) => {
    const { runDir } = held.run;
    const name = wanted.bodyName ?? SAVED_BODY;
    const limit = wanted.bodyName === undefined ? SAVED_BODY_LIMIT : PLAN_BODY_LIMIT;
    const read = await ctx.use(a.d.files.readSafe(runDir, name, limit));
    if (read.kind === 'missing') return unreadable(name, limit, 'missing');
    if (read.kind === 'refused') return unreadable(name, limit, read.why);
    const round = held.run.gateRounds + 1;
    const copy = `plan-base-${String(round)}.md`;
    await ctx.use(a.d.files.write(`${runDir}/logs`, copy, read.text));
    const step = await ctx.use(
      planBaseGate(
        deps,
        { runDir, round, mainClone: a.d.mainClone, commands: a.d.commands },
        `${runDir}/logs/${copy}`,
      ),
    );
    if (step.kind === 'ok' && step.main !== undefined) {
      await ctx.use(baseFollowed(a, held, { wanted, text: read.text, main: step.main }));
    }
    return step;
  });
}
