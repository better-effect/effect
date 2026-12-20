import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { SETUP_FIX, answerFailure, ask, choiceParser } from './ask-kit.ts';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { decodeJobLines } from './choose-jobs.ts';
import type { CheckFailed } from '@better-effect/zf-model/internal/errors.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import {
  isoOf,
  MACHINE_PATTERN,
  MAX_WORKERS,
  PREFIX_PATTERN,
} from '@better-effect/zf-model/internal/model.ts';
import type { Answer, AnswerLine, JobLine } from '@better-effect/zf-model/internal/model.ts';
import type { Prompter } from '@better-effect/zf-ports/internal/prompter.ts';
import { answerProblems, isAnswer } from '@better-effect/zf-model/internal/state-schema.ts';

export { ANSWER_CHECK, MAX_WRONG_ANSWERS, SETUP_FIX } from './ask-kit.ts';
export type { AskDeps } from './ask-kit.ts';
export {
  JOB_VENDOR_SAY,
  askJobs,
  decodeJobLines,
  jobChoiceOf,
  mergeJobLines,
  vendorClash,
} from './choose-jobs.ts';

export const MACHINE_LENGTH = 16;
export const HASH_LENGTH = 4;
const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;
export const DEFAULT_MACHINE = 'machine';
export const PREFIX_QUESTION =
  'Prefix of your slots ([a-z][a-z0-9]{0,15}). Choose a prefix that no slot of your other session tool uses on this machine:';

export interface AskInput {
  readonly setup: boolean;
  readonly login: string;
  readonly usable: readonly UsableHarness[];
  readonly host: string;
}
const WHOLE_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);
const YES: readonly string[] = Object.freeze(['y', 'yes']);
const NO: readonly string[] = Object.freeze(['n', 'no']);

export function decodeAnswer(text: string): OpResult<Answer, CheckFailed> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return err(answerFailure('answer.json is not JSON', SETUP_FIX));
  if (isAnswer(parsed.value)) return ok(parsed.value);
  return err(
    answerFailure(
      `answer.json is not valid: ${answerProblems(parsed.value).join('; ')}`,
      SETUP_FIX,
    ),
  );
}

function hashOf(text: string): string {
  let hash = FNV_OFFSET;
  for (const char of text) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME) >>> 0;
  }
  return hash.toString(36).padStart(HASH_LENGTH, '0').slice(-HASH_LENGTH);
}

export function defaultMachine(host: string): string {
  const named = host.toLowerCase().replaceAll(/[^a-z0-9-]+/gu, '-');
  const start = named.search(/[a-z]/u);
  const whole = start === -1 ? '' : named.slice(start);
  if (whole === '') return DEFAULT_MACHINE;
  if (whole.length <= MACHINE_LENGTH) return whole;
  const head = whole.slice(0, MACHINE_LENGTH - HASH_LENGTH - 1).replace(/-+$/u, '');
  return `${head}-${hashOf(whole)}`;
}

function lineProblem(line: AnswerLine, usable: readonly UsableHarness[]): string | undefined {
  const found = usable.find((item) => item.harness.id === line.harness);
  if (found === undefined) return `${line.harness} is not usable on this machine`;
  if (!found.offer.kept.some((item) => item.model === line.model)) {
    return `${line.harness} no longer offers ${line.model}`;
  }
  return Number.isInteger(line.workers) && line.workers >= 1 && line.workers <= MAX_WORKERS
    ? undefined
    : `${String(line.workers)} workers is out of range`;
}

export function answerProblem(
  answer: Answer,
  login: string,
  usable: readonly UsableHarness[],
): string | undefined {
  if (answer.login !== login) return `the saved answer is for ${answer.login}, not ${login}`;
  if (!MACHINE_PATTERN.test(answer.machine)) return 'the machine name is not valid';
  if (!PREFIX_PATTERN.test(answer.prefix)) return 'the prefix is not valid';
  const keys = answer.lines.map((line) => `${line.harness} ${line.model}`);
  if (new Set(keys).size !== keys.length) return 'a harness and model appear twice';
  const total = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  if (total < 1 || total > MAX_WORKERS) return `${String(total)} workers is out of range`;
  return answer.lines.map((line) => lineProblem(line, usable)).find((text) => text !== undefined);
}

function patternParser(pattern: Readonly<RegExp>): (text: string) => string | undefined {
  return (text) => (pattern.test(text) ? text : undefined);
}

function countParser(most: number): (text: string) => number | undefined {
  return (text) => {
    const count = WHOLE_NUMBER.test(text) ? Number(text) : undefined;
    return count !== undefined && count <= most ? count : undefined;
  };
}

function yesParser(text: string): boolean | undefined {
  const lower = text.toLowerCase();
  if (YES.includes(lower)) return true;
  return NO.includes(lower) ? false : undefined;
}

function harnessLines(
  item: UsableHarness,
  total: number,
  prompter: Prompter,
): Op<readonly AnswerLine[], CheckFailed> {
  const kind = item.harness.id;
  return op<{ errors: CheckFailed }>('ask-harness')(async (ctx) => {
    const lines: AnswerLine[] = [];
    let left = MAX_WORKERS - total;
    let models = item.offer.kept;
    while (left > 0 && models.length > 0) {
      if (lines.length > 0) {
        const more = await ctx.use(
          ask(prompter, `One more line for ${kind}? (y/n):`, yesParser, 'y or n'),
        );
        if (!more) break;
      }
      const count = await ctx.use(
        ask(
          prompter,
          `How many workers on ${kind}? (0 to ${String(left)}):`,
          countParser(left),
          `a whole number from 0 to ${String(left)}`,
        ),
      );
      if (count === 0) break;
      for (const [at, offered] of models.entries()) {
        prompter.say(`  ${String(at + 1)}. ${offered.model} (${offered.vendor})`);
      }
      const at = await ctx.use(
        ask(
          prompter,
          'Which model? (number):',
          choiceParser(models.length),
          `a number from 1 to ${String(models.length)}`,
        ),
      );
      const chosen = models[at];
      if (chosen === undefined) break;
      lines.push({ harness: kind, model: chosen.model, workers: count });
      models = models.filter((offered) => offered.model !== chosen.model);
      left -= count;
    }
    return lines;
  });
}

function questions(
  input: AskInput,
  deps: AskDeps,
  jobs: readonly JobLine[],
): Op<Answer, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-answer')(async (ctx) => {
    const fallback = defaultMachine(input.host);
    const machine = await ctx.use(
      ask(
        deps.prompter,
        `Machine name ([a-z][a-z0-9-]{0,15}) [${fallback}]:`,
        (text) => (text === '' ? fallback : patternParser(MACHINE_PATTERN)(text)),
        '[a-z][a-z0-9-]{0,15}',
      ),
    );
    const prefix = await ctx.use(
      ask(deps.prompter, PREFIX_QUESTION, patternParser(PREFIX_PATTERN), '[a-z][a-z0-9]{0,15}'),
    );
    const lines: AnswerLine[] = [];
    for (const item of input.usable) {
      const total = lines.reduce((sum, line) => sum + line.workers, 0);
      if (total >= MAX_WORKERS) break;
      lines.push(...(await ctx.use(harnessLines(item, total, deps.prompter))));
    }
    if (lines.length === 0) {
      return ctx.fail(answerFailure('nothing chosen', 'choose at least one worker'));
    }
    return {
      version: 1,
      login: input.login,
      machine,
      prefix,
      lines,
      jobs,
      savedAt: isoOf(deps.now()),
    };
  });
}

function savedJobsOf(text: string | undefined, saved: Answer | undefined): readonly JobLine[] {
  if (saved !== undefined) return saved.jobs;
  const parsed = text === undefined ? undefined : parseJson(text);
  return parsed?.kind === 'ok' && isRecord(parsed.value)
    ? decodeJobLines(parsed.value['jobs'])
    : [];
}

export function readOrAsk(input: AskInput, deps: AskDeps): Op<Answer, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-or-ask')(async (ctx) => {
    const text = await ctx.use(deps.answers.read());
    const decoded = text === undefined ? undefined : decodeAnswer(text);
    const saved = decoded?.kind === 'ok' ? decoded.value : undefined;
    if (
      !input.setup &&
      saved !== undefined &&
      answerProblem(saved, input.login, input.usable) === undefined
    ) {
      return saved;
    }
    const answer = await ctx.use(questions(input, deps, savedJobsOf(text, saved)));
    await ctx.use(deps.answers.write(answer));
    return answer;
  });
}
