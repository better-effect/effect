import { choose } from '@better-effect/tools-pick';
import type { Pick, Worker } from '@better-effect/tools-pick';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PICK_LIMIT, holdOf, orderLines } from './candidate-order.ts';
import { PICK_STATES, wipOf } from './candidate-walk.ts';
import { pickBoardSource } from './candidates.ts';
import type { BoardRead } from './candidates.ts';
import { failLine } from './errors.ts';
import type { StateError } from './errors.ts';
import { knowledgeOf } from './knowledge.ts';
import type { DirectorEnd, LoopDeps } from './loop-context.ts';
import type { Knowledge, StartPlan } from './model.ts';
import { slotsOf } from './slots.ts';
import type { SlotPlan } from './slots.ts';
import { parseTransitions } from './transition-docs.ts';

export const DRY_RUN_HEAD = 'dry run: nothing is written to the tracker and no session starts';

function workerOfPlan(slot: SlotPlan): Worker {
  return { id: slot.agentId, model: slot.model, vendor: slot.vendor, states: PICK_STATES };
}

function wanted(plan: StartPlan, line: Pick): boolean {
  return plan.flags.only === undefined || plan.flags.only.includes(line.number);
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
    const picks = await ctx.use(choose(read.board, workerOfPlan(slot), read.details, PICK_LIMIT));
    const wip = wipOf(knowledge.limitsText);
    const lines = orderLines(picks, plan.flags.first).filter(
      (line) => wanted(plan, line) && !reserved.has(line.number),
    );
    const free = lines.find((line) => holdOf(line, read.board, wip).kind === 'free');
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
    const known = await task.use(
      settle(
        knowledgeOf({
          files: deps.files,
          mainClone: plan.mainClone,
          config: plan.config,
          parse: parseTransitions,
        }),
      ),
    );
    if (known.kind !== 'ok') {
      const why = known.kind === 'failure' ? known.error.message : known.kind;
      return failed(`dry run: the process knowledge cannot be read: ${why}`);
    }
    const source =
      deps.board?.(plan.repository) ??
      pickBoardSource({ repository: plan.repository, env: deps.env });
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
