import { chooseWhole } from '@better-effect/tools-pick';
import type { Pick, Worker } from '@better-effect/tools-pick';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  PICK_LIMIT,
  flowStateOf,
  flowWalk,
  holdOf,
  latestFirst,
  orderLines,
  startsPr,
  statesOf,
  wipOf,
} from '@better-effect/zf-claims';
import type { BoardRead } from '@better-effect/zf-claims';
import { failLine } from '@better-effect/zf-model';
import type { StateError, Knowledge, StartPlan } from '@better-effect/zf-model';
import { knowledgeOfPlan } from '@better-effect/zf-process-rules';
import type { DirectorEnd, LoopDeps } from './loop-context.ts';
import { slotStatesOf, slotsOf } from '@better-effect/zf-sessions';
import type { SlotPlan } from '@better-effect/zf-sessions';

export const DRY_RUN_HEAD = 'dry run: nothing is written to the tracker and no session starts';

function workerOfPlan(slot: SlotPlan, plan: StartPlan): Worker {
  const own = statesOf(slot.model, plan.config.decide.excludedModels);
  const allowed: readonly string[] | undefined = slotStatesOf(plan.answer).get(slot.slot);
  return {
    id: slot.agentId,
    model: slot.model,
    vendor: slot.vendor,
    states: allowed === undefined ? own : own.filter((state) => allowed.includes(state)),
    sameVendorAllowed: plan.vendorPolicy.unknownAuthorsAllowed === true,
    vendorRules: plan.vendorPolicy.vendors ?? [],
  };
}

function wanted(plan: StartPlan, line: Pick): boolean {
  const listed = plan.flags.only?.includes(line.number) ?? true;
  return listed && (plan.flags.states?.some((state) => state === line.state) ?? true);
}

function lineOf(slot: SlotPlan, line: Pick): readonly string[] {
  return [
    `dry run: ${slot.slot} would take #${String(line.number)} (${line.state}) ${line.title}`,
    `dry run: would post the claim comment on #${String(line.number)} and open a ${slot.harness} session for ${slot.slot} on ${slot.model}`,
  ];
}

function pickFor(
  plan: StartPlan,
  knowledge: Knowledge,
  read: BoardRead,
  slot: SlotPlan,
  reserved: Set<number>,
): Op<readonly string[]> {
  return op('dry-run-pick')(async (ctx) => {
    const picks = await ctx.use(
      chooseWhole(
        read.board,
        workerOfPlan(slot, plan),
        read.details,
        PICK_LIMIT,
        undefined,
        undefined,
        {
          plan: knowledge.limits.wipPlan,
          code: knowledge.limits.wipCode,
        },
      ),
    );
    const wip = wipOf(knowledge.limitsText);
    const flow = flowStateOf(read.board, plan.config.flow);
    for (const line of picks) {
      if (reserved.has(line.number) && startsPr(line)) flow.started.add(line.number);
    }
    const lines = orderLines(latestFirst(picks, flow), plan.flags.first).filter(
      (line) => wanted(plan, line) && !reserved.has(line.number),
    );
    const free = lines.find(
      (line) =>
        flowWalk(line, flow).kind === 'free' && holdOf(line, read.board, wip).kind === 'free',
    );
    if (free === undefined) return [`dry run: ${slot.slot} has nothing to take`];
    reserved.add(free.number);
    return lineOf(slot, free);
  });
}

function slotsOfPlan(plan: StartPlan): readonly SlotPlan[] {
  const made = slotsOf(plan.answer, (line) => plan.vendorPolicy.vendorOf(line.model));
  return made.kind === 'ok' ? made.value : [];
}

function failed(message: string): DirectorEnd {
  return { exit: 1, reason: 'error', lines: [failLine(message, '')] };
}

export function runDryRun(plan: StartPlan, deps: LoopDeps): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('dry-run')(async (task) => {
    const known = await task.use(settle(knowledgeOfPlan(deps.files, plan)));
    if (known.kind !== 'ok') {
      const why = known.kind === 'failure' ? known.error.message : known.kind;
      return failed(`dry run: the process knowledge cannot be read: ${why}`);
    }
    const source = deps.board(plan.repository, plan.config.trustedLogins);
    const board = await task.use(settle(source.board(deps.clock.now())));
    if (board.kind !== 'ok') return failed('dry run: the board cannot be read');
    const reserved = new Set<number>();
    const lines: string[] = [DRY_RUN_HEAD];
    const limit = plan.flags.maxItems ?? Number.POSITIVE_INFINITY;
    for (const slot of slotsOfPlan(plan).slice(0, limit)) {
      lines.push(...(await task.use(pickFor(plan, known.value, board.value, slot, reserved))));
    }
    return { exit: 0, reason: 'drain', lines };
  });
}
