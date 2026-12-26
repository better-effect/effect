import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ENVIRONMENT_PREFIX } from '@better-effect/zf-model';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import { pathMatcherOf } from '@better-effect/zf-gates';
import {
  BODY_MAX,
  MAIN_CLEARED_CAUSE,
  isDecisionIssue,
  neverLineOf,
  optionsProblemOf,
  resolvedPathOf,
} from '@better-effect/zf-work-order';
import { roundOrFail } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { mainForQuestion, wantedTree } from './main-in-run.ts';

const GATE_NOT_MINE = 'gate not mine:';
const HOST_FAULT: Readonly<RegExp> = Object.freeze(
  /timed? ?-?out|\d+ ms timeout|rate.?limit|HTTP (?:403|404|429|5\d\d)|not permitted|ENOTFOUND|ECONN|EAI_AGAIN|ENOSPC|no space left|could not resolve host/iu,
);
const ABOUT_MAIN: Readonly<RegExp> = Object.freeze(
  /main-merge|\b(?:merg|conflict)\w*\b[^.\n]{0,60}\bmain\b|\bmain\b[^.\n]{0,120}\b(?:merg|conflict)\w*/iu,
);

interface Ask {
  readonly index: number;
  readonly decision: boolean;
  readonly body: string;
}

function isNamedAct({ body }: Pick<Ask, 'body'>): boolean {
  return neverLineOf(body) !== undefined;
}

function bodyFileOf(effect: ResultEffect): string | undefined {
  if (effect.kind === 'comment' && effect.marker === 'question') return effect.bodyFile;
  return isDecisionIssue(effect) ? effect.bodyFile : undefined;
}

function asksOf(a: ActInput, held: Held): Op<readonly Ask[], StateError> {
  return op<{ errors: StateError }>('question-asks')(async (ctx) => {
    const { runDir, effectsDone } = held.run;
    const found: Ask[] = [];
    for (const [index, effect] of a.result.effects.entries()) {
      const bodyFile = index < effectsDone ? undefined : bodyFileOf(effect);
      if (bodyFile === undefined) continue;
      const inside = path.relative(runDir, resolvedPathOf(runDir, bodyFile));
      const read = await ctx.use(a.d.files.readSafe(runDir, inside, BODY_MAX));
      if (read.kind !== 'text') continue;
      found.push({ index, decision: effect.kind === 'file-issue', body: read.text });
    }
    return found;
  });
}

function hostFault(cause: string): boolean {
  if (cause.startsWith(ENVIRONMENT_PREFIX)) return true;
  return cause.startsWith(GATE_NOT_MINE) && HOST_FAULT.test(cause);
}

const NO_HOST_QUESTION = `The cause is a fault of the machine or of its network, and a person cannot answer it. Nothing is posted. Write the result again with the outcome \`blocked\`, a cause that starts with \`${ENVIRONMENT_PREFIX}\`, no question, no decision issue and no label \`wait:owner\`. The runner takes the item again later and counts nothing against you. When a person must do one named act, keep the question and add the line \`Never: person-acts\` to its body.`;
const NO_MERGE_YET = `Your question is not posted: it is about main, and the director makes the merge of main in this run. It could not merge now, because the worktree holds changes or git refused. Send your files with \`change\` and the outcome \`needs-input\`. In the result after it, end with the outcome \`failed\`, the reason \`stopped\` and the cause \`${MAIN_CLEARED_CAUSE}\`: the director then merges main before it ends the run.`;

function conflictLine(a: ActInput, files: readonly string[]): string {
  const frozen =
    a.order.state === 'green' ? files.filter(pathMatcherOf(a.d.commands.frozenPaths)) : [];
  const start = `Your question is not posted: a conflict with main is no question for a person. The branch conflicts in: ${files.join(', ')}.`;
  return frozen.length > 0
    ? `${start} These files are frozen: ${frozen.join(', ')}. Dispute them as \`ai-sdlc/responsibilities/green/dispute-a-frozen-test.md\` says: the comment \`dispute\` and the swap \`green-dispute\`, without the effect \`push\`. The runner then skips the gates, and RED takes the text of main.`
    : `${start} \`inputs/main-conflicts.md\` of your run and its copies of main are new now. Clear the conflict in two steps. First send a \`change\` in which each of these files holds the text of main only: the director then merges main. Then put your change on top of the new head and send the next \`change\`. When main now does what the plan says, or does the opposite, report a plan gap.`;
}

function refused(a: ActInput, held: Held, line: string): Op<Step, StateError> {
  a.d.log.event({
    slot: held.slot.slot,
    runId: held.run.runId,
    event: 'question-refused',
    detail: { issue: held.run.issue, cause: a.result.cause ?? null },
  });
  return roundOrFail(a.d, held.slot.slot, held.run, {
    cause: 'question-refused',
    lines: [line],
    files: [],
    effectsDone: held.run.effectsDone,
  });
}

function mainStep(a: ActInput, held: Held): Op<Step, StateError> {
  return op<{ errors: StateError }>('question-about-main')(async (ctx) => {
    const tree = wantedTree(a, held);
    if (tree === undefined || !ABOUT_MAIN.test(a.result.cause ?? '')) return GO;
    const main = await ctx.use(mainForQuestion(a, held, tree));
    switch (main.kind) {
      case 'merged':
        return main.step;
      case 'conflict':
        return ctx.use(refused(a, held, conflictLine(a, main.files)));
      case 'none':
        return ctx.use(refused(a, held, NO_MERGE_YET));
      case 'current':
        return GO;
      default:
        return main satisfies never;
    }
  });
}

function optionsStep(a: ActInput, held: Held, asks: readonly Ask[]): Op<Step, StateError> {
  return op<{ errors: StateError }>('question-options')(async (ctx) => {
    for (const { index, body } of asks.filter((ask) => ask.decision && !isNamedAct(ask))) {
      const problem = optionsProblemOf(body);
      if (problem !== undefined) {
        return ctx.use(refused(a, held, `effect ${String(index)} was refused: ${problem}`));
      }
    }
    return GO;
  });
}

export const questionCheck: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-question-check')(async (ctx) => {
    if (a.d.checkQuestions !== true || a.r.from !== 'result') return GO;
    const asks = await ctx.use(asksOf(a, held));
    if (asks.length === 0) return GO;
    if (!asks.some(isNamedAct) && hostFault(a.result.cause ?? '')) {
      return ctx.use(refused(a, held, NO_HOST_QUESTION));
    }
    const main = await ctx.use(mainStep(a, held));
    return main.kind === 'go' ? ctx.use(optionsStep(a, held, asks)) : main;
  });
