import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { ResultFile, StateError } from '@better-effect/zf-model';
import { BODY_MAX, resolvedPathOf, withQuestionId } from '@better-effect/zf-work-order';
import type { QuestionNumbers } from '@better-effect/zf-work-order';
import { runnerFileOf } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

export const QUESTION_IDS_FILE = 'question-ids.json';
const ID: Readonly<RegExp> = Object.freeze(/^Q(?:\d+|#\d+(?:-\d+)?)$/u);

interface Asked {
  readonly index: number;
  readonly bodyFile: string;
}

function askedIn(result: ResultFile): readonly Asked[] {
  return result.effects.flatMap((effect, index) =>
    effect.kind === 'comment' && effect.marker === 'question'
      ? [{ index, bodyFile: effect.bodyFile }]
      : [],
  );
}

function heldIds(d: FinishDeps, runDir: string): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('question-ids')(async (ctx) => {
    const text = await ctx.use(runnerFileOf(d, runDir, QUESTION_IDS_FILE));
    const parsed = parseJson(text ?? '[]');
    const list: unknown = parsed.kind === 'ok' ? parsed.value : undefined;
    return isArray(list) ? list.filter(isString).filter((id) => ID.test(id)) : [];
  });
}

function takenId(numbers: QuestionNumbers, issue: number, at: number): Op<string> {
  return op('question-id')(async (ctx) => {
    const taken = await ctx.use(numbers.take());
    if (taken !== undefined) return `Q${String(taken)}`;
    return at === 0 ? `Q#${String(issue)}` : `Q#${String(issue)}-${String(at + 1)}`;
  });
}

function idsFor(
  d: FinishDeps,
  held: Held,
  input: { readonly numbers: QuestionNumbers; readonly count: number },
): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('question-ids-for')(async (ctx) => {
    const { runDir, issue, runId } = held.run;
    const kept = await ctx.use(heldIds(d, runDir));
    const added: string[] = [];
    for (let at = kept.length; at < input.count; at += 1) {
      added.push(await ctx.use(takenId(input.numbers, issue, at)));
    }
    if (added.length === 0) return kept;
    const ids = [...kept, ...added];
    await ctx.use(d.files.write(runDir, QUESTION_IDS_FILE, JSON.stringify(ids)));
    const detail = { issue, ids: added };
    d.log.event({ slot: held.slot.slot, runId, event: 'question-numbered', detail });
    return ids;
  });
}

function idWritten(
  d: FinishDeps,
  runDir: string,
  input: { readonly bodyFile: string; readonly id: string },
): Op<void, StateError> {
  return op<{ errors: StateError }>('question-id-written')(async (ctx) => {
    const inside = path.relative(runDir, resolvedPathOf(runDir, input.bodyFile));
    const read = await ctx.use(d.files.readSafe(runDir, inside, BODY_MAX));
    if (read.kind !== 'text') return;
    const text = withQuestionId(read.text, input.id);
    if (text !== read.text) await ctx.use(d.files.write(runDir, inside, text));
  });
}

export function questionsNumbered(
  d: FinishDeps,
  held: Held,
  result: ResultFile,
): Op<void, StateError> {
  return op<{ errors: StateError }>('questions-numbered')(async (ctx) => {
    const numbers = d.questionNumbers;
    const asked = askedIn(result);
    if (numbers === undefined || asked.length === 0) return;
    const ids = await ctx.use(idsFor(d, held, { numbers, count: asked.length }));
    for (const [at, { index, bodyFile }] of asked.entries()) {
      const id = ids[at];
      if (index < held.run.effectsDone || id === undefined) continue;
      await ctx.use(idWritten(d, held.run.runDir, { bodyFile, id }));
    }
  });
}
