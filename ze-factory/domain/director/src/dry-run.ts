import { chooseWhole } from '@better-effect/tools-pick';
import type { Pick, Worker } from '@better-effect/tools-pick';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  PICK_LIMIT,
  flowPage,
  flowWalk,
  holdOf,
  latestFirst,
  orderLines,
  readFlowState,
  startsPr,
  statesOf,
  wipOf,
} from '@better-effect/zf-claims';
import type { BoardRead, FlowState } from '@better-effect/zf-claims';
import { failLine } from '@better-effect/zf-model';
import type { StateError, Knowledge, StartPlan } from '@better-effect/zf-model';
import { knowledgeOfPlan } from '@better-effect/zf-process-rules';
import type { DirectorEnd, LoopDeps } from './loop-context.ts';
import { slotStatesOf, slotsOf } from '@better-effect/zf-sessions';
import type { SlotPlan } from '@better-effect/zf-sessions';

export const DRY_RUN_HEAD = 'dry run: nothing is written to the tracker and no session starts';

function workerOfPlan(slot: SlotPlan, plan: StartPlan): Worker {
  const own = statesOf(slot.model, plan.config.decide.excludedModels, plan.vendorPolicy.topModels);
  const allowed: readonly string[] | undefined = slotStatesOf(plan.answer).get(slot.slot);
  return {
    id: slot.agentId,
    model: slot.model,
    vendor: slot.vendor,
    states: allowed === undefined ? own : own.filter((state) => allowed.includes(state)),
    sameVendorAllowed: plan.vendorPolicy.unknownAuthorsAllowed === true,
    sameVendorReviewer: plan.vendorPolicy.sameVendorReviewers.includes(slot.vendor),
    vendorRules: plan.vendorPolicy.vendors ?? [],
    ...(plan.vendorPolicy.topModels === undefined
      ? {}
      : { topModels: plan.vendorPolicy.topModels }),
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
  taken: { readonly reserved: Set<number>; readonly flow: FlowState },
): Op<readonly string[]> {
  return op('dry-run-pick')(async (ctx) => {
    const { reserved, flow } = taken;
    const worker = workerOfPlan(slot, plan);
    const page = flowPage(read.board, worker, flow, PICK_LIMIT + reserved.size);
    const picks = await ctx.use(
      chooseWhole(
        page.board,
        worker,
        read.details,
        page.limit,
        undefined,
        undefined,
        { plan: knowledge.limits.wipPlan, code: knowledge.limits.wipCode },
        undefined,
        flow.config.startedFirst,
      ),
    );
    const wip = wipOf(knowledge.limitsText);
    const lines = orderLines(latestFirst(picks, flow), plan.flags.first).filter(
      (line) => wanted(plan, line) && !reserved.has(line.number),
    );
    const free = lines.find(
      (line) =>
        flowWalk(line, flow).kind === 'free' && holdOf(line, read.board, wip).kind === 'free',
    );
    if (free === undefined) return [`dry run: ${slot.slot} has nothing to take`];
    reserved.add(free.number);
    if (startsPr(free)) flow.started.add(free.number);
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
    const flow = await task.use(readFlowState({ ...board.value, config: plan.config.flow }));
    const taken = { reserved: new Set<number>(), flow };
    const lines: string[] = [DRY_RUN_HEAD];
    const limit = plan.flags.maxItems ?? Number.POSITIVE_INFINITY;
    for (const slot of slotsOfPlan(plan).slice(0, limit)) {
      lines.push(...(await task.use(pickFor(plan, known.value, board.value, slot, taken))));
    }
    return { exit: 0, reason: 'drain', lines };
  });
}
