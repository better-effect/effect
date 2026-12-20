import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorText, readOf } from '@better-effect/zf-model/internal/tracker-read.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';

export const NEXT_QUESTION_FILE = 'next-question.json';
export const NEXT_QUESTION_WHAT =
  'The newest question number that the tracker holds (`newest`) and the number for your question (`next`, written as Q<next>). When the read failed, both are null and `error` says why.';
const JSON_INDENT = 2;

export function nextQuestionText(tracker: TrackerPort, queue: number): Op<string> {
  return op('next-question')(async (ctx) => {
    const read = await ctx.use(readOf(tracker.newestQuestion(queue)));
    const body = read.ok
      ? { newest: read.value, next: read.value + 1 }
      : { newest: null, next: null, error: errorText(read.error) };
    return `${JSON.stringify(body, undefined, JSON_INDENT)}\n`;
  });
}
