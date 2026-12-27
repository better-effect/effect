import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { mapError } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { SETUP_FIX, answerFailure, ask, choiceParser, isEndedInput } from './ask-kit.ts';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { decodeJobLines } from './choose-jobs.ts';
import { ALL_STAGES, askStages } from './choose-stages.ts';
import type { CheckFailed, StateError, Answer, AnswerLine, JobLine } from '@better-effect/zf-model';
import {
  isoOf,
  MACHINE_PATTERN,
  PREFIX_PATTERN,
  WORK_STATE_NAMES,
  answerProblems,
  isAnswer,
} from '@better-effect/zf-model';
import type { Prompter } from '@better-effect/zf-ports';
import { offeredModel } from '@better-effect/zf-eligibility';

export { ANSWER_CHECK, MAX_WRONG_ANSWERS, SETUP_FIX } from './ask-kit.ts';
export type { AskDeps } from './ask-kit.ts';
export {
  JOB_VENDOR_SAY,
  askJobs,
  decodeJobLines,
  jobChoiceOf,
  mergeJobLines,
  vendorClash,
  vendorSay,
} from './choose-jobs.ts';

export const MACHINE_LENGTH = 16;
export const HASH_LENGTH = 4;
const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;
export const DEFAULT_MACHINE = 'machine';
export const PREFIX_QUESTION =
  'Prefix of your slots ([a-z][a-z0-9]{0,15}). Choose a prefix that no slot of your other session tool uses on this machine:';

export {
  ALL_STAGES,
  STAGES_QUESTION,
  STAGE_OPTION_LINES,
  askStages,
  stagesParser,
} from './choose-stages.ts';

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
  if (offeredModel(found.offer, line.model) === undefined) {
    return `${line.harness} no longer offers ${line.model}`;
  }
  if (line.states?.length === 0) return `the line of ${line.model} names no stage`;
  return Number.isSafeInteger(line.workers) && line.workers >= 1
    ? undefined
    : `${String(line.workers)} workers is out of range`;
}

function lineKey(line: AnswerLine): string {
  const states = line.states ?? [];
  const every = states.length === 0 || WORK_STATE_NAMES.every((state) => states.includes(state));
  return `${line.harness} ${line.model} ${every ? 'all' : [...states].toSorted().join(',')}`;
}

export function answerProblem(
  answer: Answer,
  login: string,
  usable: readonly UsableHarness[],
): string | undefined {
  if (answer.login !== login) return `the saved answer is for ${answer.login}, not ${login}`;
  if (!MACHINE_PATTERN.test(answer.machine)) return 'the machine name is not valid';
  if (!PREFIX_PATTERN.test(answer.prefix)) return 'the prefix is not valid';
  const keys = answer.lines.map(lineKey);
  if (new Set(keys).size !== keys.length) return 'a harness and model appear twice';
  const total = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  if (total < 1) return `${String(total)} workers is out of range`;
  return answer.lines.map((line) => lineProblem(line, usable)).find((text) => text !== undefined);
}

function patternParser(pattern: Readonly<RegExp>): (text: string) => string | undefined {
  return (text) => (pattern.test(text) ? text : undefined);
}

function countParser(text: string): number | undefined {
  const count = WHOLE_NUMBER.test(text) ? Number(text) : undefined;
  return count !== undefined && Number.isSafeInteger(count) ? count : undefined;
}

function yesParser(text: string): boolean | undefined {
  const lower = text.toLowerCase();
  if (YES.includes(lower)) return true;
  return NO.includes(lower) ? false : undefined;
}

function harnessLines(
  item: UsableHarness,
  prompter: Prompter,
): Op<readonly AnswerLine[], CheckFailed> {
  const kind = item.harness.id;
  return op<{ errors: CheckFailed }>('ask-harness')(async (ctx) => {
    const lines: AnswerLine[] = [];
    let models = item.offer.kept;
    while (models.length > 0) {
      if (lines.length > 0) {
        const more = await ctx.use(
          ask(prompter, `One more line for ${kind}? (y/n):`, yesParser, 'y or n'),
        );
        if (!more) break;
      }
      const count = await ctx.use(
        ask(
          prompter,
          `How many workers on ${kind}? (0 or more):`,
          countParser,
          'a whole number, 0 or more',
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
      const stages = await ctx.use(askStages(prompter));
      lines.push({
        harness: kind,
        model: chosen.model,
        workers: count,
        ...(stages === ALL_STAGES ? {} : { states: stages }),
      });
      models = models.filter((offered) => offered.model !== chosen.model);
    }
    return lines;
  });
}

function keptLineText(line: AnswerLine): string {
  const stages = line.states === undefined ? 'every stage' : line.states.join(', ');
  return `  ${line.model}  x${String(line.workers)}  stages: ${stages}`;
}

function keptOrAsked(
  item: UsableHarness,
  prompter: Prompter,
  last: Answer | undefined,
): Op<readonly AnswerLine[], CheckFailed> {
  const kind = item.harness.id;
  return op<{ errors: CheckFailed }>('ask-kept-lines')(async (ctx) => {
    const kept = (last?.lines ?? []).filter(
      (line) => line.harness === kind && lineProblem(line, [item]) === undefined,
    );
    if (kept.length === 0) return await ctx.use(harnessLines(item, prompter));
    prompter.say(`Last time on ${kind}:`);
    for (const line of kept) prompter.say(keptLineText(line));
    const keep = await ctx.use(
      ask(
        prompter,
        `Keep these lines for ${kind}? (y/n) [y]:`,
        (text) => (text === '' ? true : yesParser(text)),
        'y or n',
      ),
    );
    return keep ? kept : await ctx.use(harnessLines(item, prompter));
  });
}

function prefixOf(prompter: Prompter, last: Answer | undefined): Op<string, CheckFailed> {
  const kept = last !== undefined && PREFIX_PATTERN.test(last.prefix) ? last.prefix : undefined;
  return kept === undefined
    ? ask(prompter, PREFIX_QUESTION, patternParser(PREFIX_PATTERN), '[a-z][a-z0-9]{0,15}')
    : ask(
        prompter,
        `Prefix of your slots ([a-z][a-z0-9]{0,15}) [${kept}]:`,
        (text) => (text === '' ? kept : patternParser(PREFIX_PATTERN)(text)),
        '[a-z][a-z0-9]{0,15}',
      );
}

function questions(
  input: AskInput,
  deps: AskDeps,
  jobs: readonly JobLine[],
  last?: Answer,
): Op<Answer, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-answer')(async (ctx) => {
    const fallback =
      last !== undefined && MACHINE_PATTERN.test(last.machine)
        ? last.machine
        : defaultMachine(input.host);
    const machine = await ctx.use(
      ask(
        deps.prompter,
        `Machine name ([a-z][a-z0-9-]{0,15}) [${fallback}]:`,
        (text) => (text === '' ? fallback : patternParser(MACHINE_PATTERN)(text)),
        '[a-z][a-z0-9-]{0,15}',
      ),
    );
    const prefix = await ctx.use(prefixOf(deps.prompter, last));
    const lines: AnswerLine[] = [];
    for (const item of input.usable) {
      lines.push(...(await ctx.use(keptOrAsked(item, deps.prompter, last))));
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

function refusalOf(
  decoded: OpResult<Answer, CheckFailed> | undefined,
  input: AskInput,
): string | undefined {
  if (decoded === undefined) return undefined;
  if (decoded.kind !== 'ok') return decoded.error.message;
  return answerProblem(decoded.value, input.login, input.usable);
}

function lastOf(saved: Answer | undefined, login: string): Answer | undefined {
  return saved?.login === login ? saved : undefined;
}

export const REFUSED_PREFIX = 'the saved answer is refused: ';

export function readOrAsk(input: AskInput, deps: AskDeps): Op<Answer, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-or-ask')(async (ctx) => {
    const text = await ctx.use(deps.answers.read());
    const decoded = text === undefined ? undefined : decodeAnswer(text);
    const saved = decoded?.kind === 'ok' ? decoded.value : undefined;
    const refusal = refusalOf(decoded, input);
    if (!input.setup && saved !== undefined && refusal === undefined) return saved;
    const asking = questions(input, deps, savedJobsOf(text, saved), lastOf(saved, input.login));
    if (input.setup || refusal === undefined) {
      const answer = await ctx.use(asking);
      await ctx.use(deps.answers.write(answer));
      return answer;
    }
    deps.prompter.say(`contribute: ${REFUSED_PREFIX}${refusal}`);
    const answer = await ctx.use(
      mapError(asking, (error) =>
        isEndedInput(error) ? answerFailure(`${REFUSED_PREFIX}${refusal}`, SETUP_FIX) : error,
      ),
    );
    await ctx.use(deps.answers.write(answer));
    return answer;
  });
}
