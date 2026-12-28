import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import {
  RUN_FILES,
  SESSION_CHECKS_MAX,
  sessionCheckFiles,
  sessionCheckOfWords,
  sessionCheckResultOf,
} from '@better-effect/zf-model';
import type { SessionCheckAsk, SessionCheckVerdict, StateError } from '@better-effect/zf-model';
import { createWithText, readTextFile } from '@better-effect/zf-host-node';
import { entryOf } from './airlocks/run-folder.ts';

export const ANSWER_POLL_MS = 500;
export const ANSWER_LIMIT_MS = 480_000;
export const EXIT_OF: Readonly<Record<SessionCheckVerdict, number>> = Object.freeze({
  pass: 0,
  fail: 1,
  refused: 64,
  busy: 75,
  'time-limit': 124,
  'not-run': 75,
});

export interface CheckInput {
  readonly words: readonly string[];
  readonly folder: string;
  readonly pid: number;
  readonly clock: Clock;
}
export interface CheckEnd {
  readonly code: number;
  readonly text: string;
}

function refused(why: string): CheckEnd {
  return { code: EXIT_OF.refused, text: `session-check: refused: ${why}` };
}

function placed(input: CheckInput, ask: SessionCheckAsk): Op<number | undefined, StateError> {
  return op<{ errors: StateError }>('session-check-place')(async (ctx) => {
    for (let check = 1; check <= SESSION_CHECKS_MAX; check += 1) {
      const names = sessionCheckFiles(check);
      const request = path.join(input.folder, names.request);
      const result = await ctx.use(entryOf(path.join(input.folder, names.result)));
      if (result !== 'missing' || (await ctx.use(entryOf(request))) !== 'missing') continue;
      if (await ctx.use(createWithText(request, `${JSON.stringify(ask)}\n`, input.pid)))
        return check;
    }
    return undefined;
  });
}

function answerOf(folder: string, check: number): Op<CheckEnd | undefined, StateError> {
  return op<{ errors: StateError }>('session-check-answer')(async (ctx) => {
    const text = await ctx.use(readTextFile(path.join(folder, sessionCheckFiles(check).result)));
    const result = text === undefined ? undefined : sessionCheckResultOf(text);
    if (result === undefined) return undefined;
    const log = result.log === null ? '' : `\nlog: ${result.log}`;
    return {
      code: EXIT_OF[result.verdict],
      text: `session-check: ${result.verdict}: ${result.text}${log}`,
    };
  });
}

function asked(input: CheckInput, ask: SessionCheckAsk): Op<CheckEnd, StateError> {
  return op<{ errors: StateError }>('session-check-ask')(async (ctx) => {
    const { clock, folder } = input;
    if ((await ctx.use(entryOf(path.join(folder, RUN_FILES.order)))) !== 'file') {
      return refused('start it from the run folder of your work order');
    }
    const check = await ctx.use(placed(input, ask));
    if (check === undefined) {
      return refused(`a run has at most ${String(SESSION_CHECKS_MAX)} checks`);
    }
    const until = clock.now() + ANSWER_LIMIT_MS;
    while (clock.now() < until) {
      const answer = await ctx.use(answerOf(folder, check));
      if (answer !== undefined) return answer;
      await clock.sleep(ANSWER_POLL_MS, { signal: ctx.signal });
    }
    return {
      code: EXIT_OF.busy,
      text: 'session-check: busy: no answer came. Go on: the gates check it',
    };
  });
}

export function sessionCheck(input: CheckInput): Op<CheckEnd> {
  return op('session-check')(async (ctx) => {
    const read = sessionCheckOfWords(input.words);
    if (read.kind === 'refused') return refused(read.why);
    const ended = await ctx.use(settle(asked(input, read.ask)));
    return ended.kind === 'ok' ? ended.value : refused('the run folder cannot be used');
  });
}
