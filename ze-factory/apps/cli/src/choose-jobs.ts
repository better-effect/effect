import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { SETUP_FIX, answerFailure, ask, choiceParser } from './ask-kit.ts';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { DEFAULT_JOB_MINUTES, isCodeOnly, vendorLineOf } from '@better-effect/zf-job-contract';
import type { JobPlugin, VendorPair } from '@better-effect/zf-job-contract';
import {
  CODE_HARNESS,
  CODE_MODEL,
  CheckFailed,
  isHarnessID,
  isJobName,
  isoOf,
  ownValue,
} from '@better-effect/zf-model';
import type { StateError, Answer, JobChoice, JobLine, JobName } from '@better-effect/zf-model';
import { JOB_NAMES, JOBS } from '@better-effect/zf-registry';
import { offeredModel } from '@better-effect/zf-eligibility';
import { vendorClashes, whyNot } from './jobs-to-start.ts';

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
  readonly plugins?: readonly JobPlugin[];
}
export interface JobsAsked {
  readonly answer: Answer;
  readonly choices: readonly JobChoice[];
}

function isJob(text: unknown): text is JobName {
  return JOB_NAMES.some((known) => known === text);
}

function jobLineOf(item: unknown, named: (text: unknown) => boolean): JobLine | undefined {
  if (!isRecord(item)) return undefined;
  const { job, harness, model, everyMinutes } = item;
  if (!isJobName(job) || !named(job) || !isHarnessID(harness)) return undefined;
  if (typeof model !== 'string' || typeof everyMinutes !== 'number') return undefined;
  return Number.isInteger(everyMinutes) ? { job, harness, model, everyMinutes } : undefined;
}

export function decodeJobLines(
  raw: unknown,
  named: (text: unknown) => boolean = isJob,
): readonly JobLine[] {
  if (!isArray(raw)) return [];
  const lines: JobLine[] = [];
  for (const item of raw) {
    const line = jobLineOf(item, named);
    if (line !== undefined && !lines.some((each) => each.job === line.job)) lines.push(line);
  }
  return lines;
}

function codeChoiceOf(job: JobName, minutes: Readonly<Record<JobName, number>>): JobChoice {
  return {
    job,
    harness: CODE_HARNESS,
    model: CODE_MODEL,
    everyMinutes: ownValue(minutes, job) ?? DEFAULT_JOB_MINUTES,
    vendor: CODE_HARNESS,
  };
}

export function jobChoiceOf(
  line: JobLine,
  usable: readonly UsableHarness[],
  minutes: Readonly<Record<JobName, number>>,
  plugins: readonly JobPlugin[] = JOBS,
): JobChoice | undefined {
  if (isCodeOnly(plugins, line.job)) return codeChoiceOf(line.job, minutes);
  const found = usable.find((item) => item.harness.id === line.harness);
  const offered = found === undefined ? undefined : offeredModel(found.offer, line.model);
  return offered === undefined
    ? undefined
    : {
        job: line.job,
        harness: line.harness,
        model: line.model,
        everyMinutes: ownValue(minutes, line.job) ?? line.everyMinutes,
        vendor: offered.vendor,
      };
}

export function vendorSay(pair: VendorPair): string {
  return `contribute: ${vendorLineOf(pair)}. Choose the ${pair.job} again.`;
}

function namesOf(plugins: readonly JobPlugin[]): readonly JobName[] {
  return plugins.map(({ name }) => name);
}

export function mergeJobLines(
  saved: readonly JobLine[],
  chosen: readonly JobChoice[],
  plugins: readonly JobPlugin[] = JOBS,
): readonly JobLine[] {
  const names = namesOf(plugins);
  const known = names.flatMap((job): readonly JobLine[] => {
    const choice = chosen.find((each) => each.job === job);
    if (choice !== undefined) {
      const { harness, model, everyMinutes } = choice;
      return [{ job, harness, model, everyMinutes }];
    }
    const old = saved.find((each) => each.job === job);
    return old === undefined ? [] : [old];
  });
  return [...known, ...saved.filter((each) => !names.includes(each.job))];
}

function askOne(
  job: JobName,
  input: Pick<JobsInput, 'usable' | 'minutes' | 'plugins'>,
  deps: AskDeps,
): Op<JobChoice, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-job')(async (ctx) => {
    if (isCodeOnly(input.plugins ?? JOBS, job)) return codeChoiceOf(job, input.minutes);
    const kinds = input.usable.map((item) => item.harness.id);
    const kind = await ctx.use(
      ask(
        deps.prompter,
        `Harness for the ${job} job (${kinds.join(', ')}):`,
        (text) => kinds.find((known) => known === text),
        kinds.join(', '),
      ),
    );
    const models = input.usable.find((item) => item.harness.id === kind)?.offer.kept ?? [];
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
      everyMinutes: ownValue(input.minutes, job) ?? DEFAULT_JOB_MINUTES,
      vendor: chosen.vendor,
    };
  });
}

export function codeLinesOf(answer: Answer, plugins: readonly JobPlugin[] = JOBS): Answer {
  const jobs = answer.jobs.map((line) =>
    isCodeOnly(plugins, line.job) ? { ...line, harness: CODE_HARNESS, model: CODE_MODEL } : line,
  );
  return { ...answer, jobs };
}

function wantedOf({ jobs, plugins = JOBS }: JobsInput): readonly JobName[] {
  return namesOf(plugins).filter((job) => jobs.includes(job));
}

function savedChoice(input: JobsInput, job: JobName): JobChoice | undefined {
  const line = input.answer.jobs.find((each) => each.job === job);
  return input.setup || line === undefined
    ? undefined
    : jobChoiceOf(line, input.usable, input.minutes, input.plugins);
}

function settleClash(
  input: JobsInput,
  deps: AskDeps,
  choices: readonly JobChoice[],
): Op<readonly JobChoice[], CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-job-clash')(async (ctx) => {
    let current = choices;
    for (const pair of vendorClashes(current, input.plugins)) {
      for (
        let clash = 1;
        vendorClashes(current, input.plugins).some((item) => item.job === pair.job);
        clash += 1
      ) {
        if (clash >= MAX_CLASHES) {
          return ctx.fail(
            new CheckFailed({
              check: JOBS_CHECK,
              message: vendorLineOf(pair),
              fix: `choose a model of another vendor for the ${pair.job}`,
            }),
          );
        }
        deps.prompter.say(vendorSay(pair));
        const { job } = pair;
        const again = await ctx.use(askOne(job, input, deps));
        current = current.map((choice) => (choice.job === job ? again : choice));
      }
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
    for (const job of wantedOf(input)) {
      const found = savedChoice(input, job);
      if (found !== undefined) kept.push(found);
      else {
        const line = input.answer.jobs.find((each) => each.job === job);
        await ctx.use(leftOutOf(input, deps, job, whyNot(line)));
      }
    }
    const pairs = vendorClashes(kept, input.plugins);
    for (const pair of pairs) {
      const reason = `it runs on the vendor of the ${pair.other}`;
      await ctx.use(leftOutOf(input, deps, pair.job, reason));
    }
    return kept.filter((choice) => !pairs.some((pair) => pair.job === choice.job));
  });
}

function missingLine(input: JobsInput): JobName | undefined {
  return wantedOf(input).find((job) => !input.answer.jobs.some((line) => line.job === job));
}

export function askJobs(input: JobsInput, deps: AskDeps): Op<JobsAsked, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('ask-jobs')(async (ctx) => {
    if (input.jobs.length === 0) return { answer: input.answer, choices: [] };
    if (input.restart === true && missingLine(input) === undefined) {
      return { answer: input.answer, choices: await ctx.use(restartChoices(input, deps)) };
    }
    const wanted = wantedOf(input);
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
      jobs: mergeJobLines(input.answer.jobs, choices, input.plugins),
      savedAt: isoOf(deps.now()),
    };
    await ctx.use(deps.answers.write(answer));
    return { answer, choices };
  });
}
