import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { SETUP_FIX, answerFailure, ask, choiceParser } from './ask-kit.ts';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { CheckFailed } from './errors.ts';
import type { StateError } from './errors.ts';
import { VENDOR_LINE } from './job-lease.ts';
import { HARNESS_KINDS, isoOf, JOB_NAMES } from './model.ts';
import type { Answer, HarnessKind, JobLine, JobName } from './model.ts';

export const JOB_VENDOR_SAY =
  'contribute: the watch runs on a model of another vendor than the sweep. Choose the watch again.';
export const MAX_CLASHES = 3;
export const JOBS_CHECK = 'jobs';

export interface JobChoice extends JobLine {
  readonly vendor: string;
}
export interface JobsInput {
  readonly jobs: readonly JobName[];
  readonly answer: Answer;
  readonly usable: readonly UsableHarness[];
  readonly setup: boolean;
  readonly minutes: Readonly<Record<JobName, number>>;
}
export interface JobsAsked {
  readonly answer: Answer;
  readonly choices: readonly JobChoice[];
}

function isJob(text: unknown): text is JobName {
  return JOB_NAMES.some((known) => known === text);
}

function isHarness(text: unknown): text is HarnessKind {
  return HARNESS_KINDS.some((known) => known === text);
}

function jobLineOf(item: unknown): JobLine | undefined {
  if (!isRecord(item)) return undefined;
  const { job, harness, model, everyMinutes } = item;
  if (!isJob(job) || !isHarness(harness)) return undefined;
  if (typeof model !== 'string' || typeof everyMinutes !== 'number') return undefined;
  return Number.isInteger(everyMinutes) ? { job, harness, model, everyMinutes } : undefined;
}

export function decodeJobLines(raw: unknown): readonly JobLine[] {
  if (!isArray(raw)) return [];
  const lines: JobLine[] = [];
  for (const item of raw) {
    const line = jobLineOf(item);
    if (line !== undefined && !lines.some((each) => each.job === line.job)) lines.push(line);
  }
  return lines;
}

export function jobChoiceOf(
  line: JobLine,
  usable: readonly UsableHarness[],
  minutes: Readonly<Record<JobName, number>>,
): JobChoice | undefined {
  const found = usable.find((item) => item.harness.kind === line.harness);
  const offered = found?.offer.kept.find((item) => item.model === line.model);
  return offered === undefined
    ? undefined
    : {
        job: line.job,
        harness: line.harness,
        model: line.model,
        everyMinutes: minutes[line.job],
        vendor: offered.vendor,
      };
}

export function vendorClash(choices: readonly JobChoice[]): boolean {
  const sweep = choices.find((choice) => choice.job === 'sweep');
  const watch = choices.find((choice) => choice.job === 'watch');
  return sweep !== undefined && watch !== undefined && sweep.vendor === watch.vendor;
}

export function mergeJobLines(
  saved: readonly JobLine[],
  chosen: readonly JobChoice[],
): readonly JobLine[] {
  return JOB_NAMES.flatMap((job): readonly JobLine[] => {
    const choice = chosen.find((each) => each.job === job);
    if (choice !== undefined) {
      return [
        {
          job: choice.job,
          harness: choice.harness,
          model: choice.model,
          everyMinutes: choice.everyMinutes,
        },
      ];
    }
    const old = saved.find((each) => each.job === job);
    return old === undefined ? [] : [old];
  });
}

function askOne(
  job: JobName,
  input: Pick<JobsInput, 'usable' | 'minutes'>,
  deps: AskDeps,
): Op<JobChoice, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-job')(async (ctx) => {
    const kinds = input.usable.map((item) => item.harness.kind);
    const kind = await ctx.use(
      ask(
        deps.prompter,
        `Harness for the ${job} job (${kinds.join(', ')}):`,
        (text) => kinds.find((known) => known === text),
        kinds.join(', '),
      ),
    );
    const models = input.usable.find((item) => item.harness.kind === kind)?.offer.kept ?? [];
    for (const [at, offered] of models.entries()) {
      deps.prompter.say(`  ${String(at + 1)}. ${offered.model} (${offered.vendor})`);
    }
    const at = await ctx.use(
      ask(
        deps.prompter,
        `Which model for the ${job} job? (number):`,
        choiceParser(models.length),
        `a number from 1 to ${String(models.length)}`,
      ),
    );
    const chosen = models[at];
    if (chosen === undefined) {
      return ctx.fail(answerFailure('no valid answer', SETUP_FIX));
    }
    return {
      job,
      harness: kind,
      model: chosen.model,
      everyMinutes: input.minutes[job],
      vendor: chosen.vendor,
    };
  });
}

function savedChoice(input: JobsInput, job: JobName): JobChoice | undefined {
  const line = input.answer.jobs.find((each) => each.job === job);
  return input.setup || line === undefined
    ? undefined
    : jobChoiceOf(line, input.usable, input.minutes);
}

function settleClash(
  input: JobsInput,
  deps: AskDeps,
  choices: readonly JobChoice[],
): Op<readonly JobChoice[], CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-job-clash')(async (ctx) => {
    let current = choices;
    for (let clash = 1; vendorClash(current); clash += 1) {
      if (clash >= MAX_CLASHES) {
        return ctx.fail(
          new CheckFailed({
            check: JOBS_CHECK,
            message: VENDOR_LINE,
            fix: 'choose a model of another vendor for the watch',
          }),
        );
      }
      deps.prompter.say(JOB_VENDOR_SAY);
      const again = await ctx.use(askOne('watch', input, deps));
      current = current.map((choice) => (choice.job === 'watch' ? again : choice));
    }
    return current;
  });
}

export function askJobs(input: JobsInput, deps: AskDeps): Op<JobsAsked, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('ask-jobs')(async (ctx) => {
    if (input.jobs.length === 0) return { answer: input.answer, choices: [] };
    const wanted = JOB_NAMES.filter((job) => input.jobs.includes(job));
    let changed = false;
    const first: JobChoice[] = [];
    for (const job of wanted) {
      const kept = savedChoice(input, job);
      changed ||= kept === undefined;
      first.push(kept ?? (await ctx.use(askOne(job, input, deps))));
    }
    const choices = await ctx.use(settleClash(input, deps, first));
    changed ||= choices.some((choice, at) => choice !== first[at]);
    if (!changed) return { answer: input.answer, choices };
    const answer: Answer = {
      ...input.answer,
      jobs: mergeJobLines(input.answer.jobs, choices),
      savedAt: isoOf(deps.now()),
    };
    await ctx.use(deps.answers.write(answer));
    return { answer, choices };
  });
}
