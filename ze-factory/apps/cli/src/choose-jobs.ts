import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { SETUP_FIX, answerFailure, ask, choiceParser } from './ask-kit.ts';
import type { AskDeps } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { DEFAULT_JOB_MINUTES, vendorLineOf, vendorPairsOf } from '@better-effect/zf-job-contract';
import type { VendorPair } from '@better-effect/zf-job-contract';
import { CheckFailed, isHarnessID, isoOf } from '@better-effect/zf-model';
import type { StateError, Answer, JobChoice, JobLine, JobName } from '@better-effect/zf-model';
import { JOB_NAMES, JOBS } from '@better-effect/zf-registry';
import { offeredModel } from '@better-effect/zf-eligibility';
import { JOB_NOT_OFFERED } from './jobs-to-start.ts';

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

export function jobChoiceOf(
  line: JobLine,
  usable: readonly UsableHarness[],
  minutes: Readonly<Record<JobName, number>>,
): JobChoice | undefined {
  const found = usable.find((item) => item.harness.id === line.harness);
  const offered = found === undefined ? undefined : offeredModel(found.offer, line.model);
  return offered === undefined
    ? undefined
    : {
        job: line.job,
        harness: line.harness,
        model: line.model,
        everyMinutes: minutes[line.job] ?? line.everyMinutes,
        vendor: offered.vendor,
      };
}

export function vendorClash(choices: readonly JobChoice[]): VendorPair | undefined {
  const vendorOf = (name: JobName): string | undefined =>
    choices.find((choice) => choice.job === name)?.vendor;
  return vendorPairsOf(JOBS).find(({ job, other }) => {
    const vendor = vendorOf(other);
    return vendor !== undefined && vendor === vendorOf(job);
  });
}

export function vendorSay(pair: VendorPair): string {
  return `contribute: ${vendorLineOf(pair)}. Choose the ${pair.job} again.`;
}

export function mergeJobLines(
  saved: readonly JobLine[],
  chosen: readonly JobChoice[],
): readonly JobLine[] {
  const known = JOB_NAMES.flatMap((job): readonly JobLine[] => {
    const choice = chosen.find((each) => each.job === job);
    if (choice !== undefined) {
      const { harness, model, everyMinutes } = choice;
      return [{ job, harness, model, everyMinutes }];
    }
    const old = saved.find((each) => each.job === job);
    return old === undefined ? [] : [old];
  });
  return [...known, ...saved.filter((each) => !JOB_NAMES.includes(each.job))];
}

function askOne(
  job: JobName,
  input: Pick<JobsInput, 'usable' | 'minutes'>,
  deps: AskDeps,
): Op<JobChoice, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-job')(async (ctx) => {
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
      everyMinutes: input.minutes[job] ?? DEFAULT_JOB_MINUTES,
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
    let pair = vendorClash(current);
    for (let clash = 1; pair !== undefined; clash += 1) {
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
      pair = vendorClash(current);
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
    const pair = vendorClash(kept);
    if (pair === undefined) return kept;
    const reason = `it runs on the vendor of the ${pair.other}`;
    await ctx.use(leftOutOf(input, deps, pair.job, reason));
    return kept.filter((choice) => choice.job !== pair.job);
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
