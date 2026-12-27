import { notImplemented, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { CheckFailed, isHarnessID, isoOf, JOB_NAMES } from '@better-effect/zf-model';
import type { StateError, Answer, JobChoice, JobLine, JobName } from '@better-effect/zf-model';
import type { VendorPair } from '@better-effect/zf-job-contract';
import { VENDOR_LINE } from '@better-effect/zf-jobs';
import { JOB_NOT_OFFERED } from './jobs-to-start.ts';

export const JOB_VENDOR_SAY =
  'contribute: the watch runs on a model of another vendor than the sweep. Choose the watch again.';
export const MAX_CLASHES = 3;
export const JOBS_CHECK = 'jobs';

export interface JobsInput {
  readonly jobs: readonly JobName[];
  readonly answer: Answer;
  readonly usable: readonly UsableHarness[];
  readonly setup: boolean;
  readonly minutes: Readonly<Record<JobName, number>>;
  readonly restart?: boolean;
  readonly leftOut?: (job: JobName, reason: string) => Op<void>;
}
export interface JobsAsked {
  readonly answer: Answer;
  readonly choices: readonly JobChoice[];
}

function isJob(text: unknown): text is JobName {
  return JOB_NAMES.some((known) => known === text);
}

function jobLineOf(item: unknown): JobLine | undefined {
  if (!isRecord(item)) return undefined;
  const { job, harness, model, everyMinutes } = item;
  if (!isJob(job) || !isHarnessID(harness)) return undefined;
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

export const jobChoiceOf: (
  line: JobLine,
  usable: readonly UsableHarness[],
  minutes: Readonly<Record<JobName, number>>,
) => JobChoice | undefined = notImplemented;

export const vendorSay: (pair: VendorPair) => string = notImplemented;

export function vendorClash(choices: readonly JobChoice[]): boolean {
  const sweep = choices.find((choice) => choice.job === 'sweep');
  const watch = choices.find((choice) => choice.job === 'watch');
  return sweep !== undefined && sweep.vendor === watch?.vendor;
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

const askOne: (
  job: JobName,
  input: Pick<JobsInput, 'usable' | 'minutes'>,
  deps: AskDeps,
) => Op<JobChoice, CheckFailed> = notImplemented;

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

function leftOutOf(input: JobsInput, deps: AskDeps, job: JobName, reason: string): Op<void> {
  return op('job-left-out')(async (ctx) => {
    const line = input.answer.jobs.find((each) => each.job === job);
    const what = line === undefined ? job : `${job} (${line.harness} ${line.model})`;
    deps.prompter.say(`restart: the ${what} job is left out for this start: ${reason}`);
    if (input.leftOut !== undefined) await ctx.use(input.leftOut(job, reason));
  });
}

function restartChoices(input: JobsInput, deps: AskDeps): Op<readonly JobChoice[]> {
  return op('restart-job-choices')(async (ctx) => {
    const kept: JobChoice[] = [];
    for (const job of JOB_NAMES.filter((each) => input.jobs.includes(each))) {
      const found = savedChoice(input, job);
      if (found !== undefined) kept.push(found);
      else await ctx.use(leftOutOf(input, deps, job, JOB_NOT_OFFERED));
    }
    if (!vendorClash(kept)) return kept;
    await ctx.use(leftOutOf(input, deps, 'watch', 'it runs on the vendor of the sweep'));
    return kept.filter((choice) => choice.job !== 'watch');
  });
}

function missingLine(input: JobsInput): JobName | undefined {
  return JOB_NAMES.filter((job) => input.jobs.includes(job)).find(
    (job) => !input.answer.jobs.some((line) => line.job === job),
  );
}

export function askJobs(input: JobsInput, deps: AskDeps): Op<JobsAsked, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('ask-jobs')(async (ctx) => {
    if (input.jobs.length === 0) return { answer: input.answer, choices: [] };
    if (input.restart === true && missingLine(input) === undefined) {
      return { answer: input.answer, choices: await ctx.use(restartChoices(input, deps)) };
    }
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
