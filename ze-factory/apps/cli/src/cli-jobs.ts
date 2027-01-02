import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { MachineReport } from './checks.ts';
import { askJobs, jobChoiceOf } from './choose-jobs.ts';
import type { JobsAsked } from './choose-jobs.ts';
import { jobsToStart } from './jobs-to-start.ts';
import type { JobsPlan } from '@better-effect/zf-director';
import type { AskDeps } from './ask-kit.ts';
import type {
  CheckFailed,
  StateError,
  Answer,
  DirectorConfig,
  Flags,
  JobChoice,
  JobName,
} from '@better-effect/zf-model';
import { leasesOf, jobIntervals } from '@better-effect/zf-jobs';
import type { JobLease } from '@better-effect/zf-jobs';
import { JOBS } from '@better-effect/zf-registry';
import { DEFAULT_JOBS, agentIDOf } from '@better-effect/zf-model';
import type { DirectorFiles, IssueTrackerPort } from '@better-effect/zf-ports';
import type { JobSummaryInput } from './summary.ts';
import { eventTextOf } from './restart-answer.ts';

export interface JobStart {
  readonly flags: Flags;
  readonly config: DirectorConfig;
  readonly mainClone: string;
  readonly answer: Answer;
  readonly report: MachineReport;
  readonly repository: string;
}
export interface JobDeps {
  readonly files: DirectorFiles;
  readonly tracker: IssueTrackerPort;
  readonly ask: AskDeps;
  readonly restart?: boolean;
  readonly event?: (line: string) => Op<void>;
}
export interface JobsRead {
  readonly answer: Answer;
  readonly summary: JobSummaryInput | undefined;
  readonly jobs: readonly JobName[];
}

function leasesRead(tracker: IssueTrackerPort, now: number): Op<readonly JobLease[] | undefined> {
  return op('read-job-leases')(async (ctx) => {
    const log = await ctx.use(settle(tracker.sweepLog()));
    if (log.kind !== 'ok' || log.value === undefined) return undefined;
    const comments = await ctx.use(settle(tracker.comments(log.value.number)));
    return comments.kind === 'ok' ? leasesOf(comments.value, log.value.number, now) : undefined;
  });
}

function leftOutEvent(
  write: (line: string) => Op<void>,
  now: () => number,
): (job: JobName, reason: string) => Op<void> {
  return (job, reason) => write(eventTextOf(now(), 'job-left-out', { job, reason }));
}

function planOf(start: JobStart, answer: Answer): JobsPlan {
  return jobsToStart({
    flagged: start.flags.jobs,
    unknown: start.flags.unknownJobs ?? [],
    fromAnswer: (start.config.jobs ?? DEFAULT_JOBS).fromAnswer,
    answer,
    usable: start.report.usable,
    leftOut: start.report.leftOut ?? [],
  });
}

function leftOutLines(start: JobStart, deps: JobDeps, planned: JobsPlan): Op<void> {
  return op('jobs-left-out')(async (ctx) => {
    const unsaid = planned.leftOut.filter(({ job }) => !start.flags.jobs.includes(job));
    for (const { job, reason } of unsaid) {
      const origin = start.answer.jobs.some((line) => line.job === job) ? ' of answer.json' : '';
      deps.ask.prompter.say(`contribute: the ${job} job${origin} is not started: ${reason}`);
      if (deps.event === undefined || start.flags.dryRun) continue;
      await ctx.use(leftOutEvent(deps.event, deps.ask.now)(job, reason));
    }
  });
}

function choicesOf(
  start: JobStart,
  input: {
    readonly answer: Answer;
    readonly planned: JobsPlan;
    readonly minutes: Readonly<Record<JobName, number>>;
  },
): readonly JobChoice[] {
  const { answer, planned, minutes } = input;
  return planned.jobs.flatMap((job) => {
    const line = answer.jobs.find((each) => each.job === job);
    const saved = line === undefined ? undefined : jobChoiceOf(line, start.report.usable, minutes);
    return saved === undefined ? [] : [saved];
  });
}

export function readJobs(start: JobStart, deps: JobDeps): Op<JobsRead, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-jobs')(async (ctx) => {
    const { flags, answer } = start;
    if (flags.jobs.length === 0 && flags.unknownJobs === undefined && answer.jobs.length === 0) {
      return { answer, summary: undefined, jobs: [] };
    }
    const limits = await ctx.use(
      deps.files.readText(path.join(start.mainClone, start.config.limitsFile)),
    );
    const { minutes } = jobIntervals(limits ?? '', JOBS);
    const asked: JobsAsked = await ctx.use(
      askJobs(
        {
          jobs: flags.jobs,
          answer,
          usable: start.report.usable,
          setup: flags.setup,
          minutes,
          ...(deps.restart === true ? { restart: true } : {}),
          ...(deps.event === undefined ? {} : { leftOut: leftOutEvent(deps.event, deps.ask.now) }),
        },
        deps.ask,
      ),
    );
    const planned = planOf(start, asked.answer);
    await ctx.use(leftOutLines(start, deps, planned));
    const choices = choicesOf(start, { answer: asked.answer, planned, minutes });
    const now = deps.ask.now();
    const leases =
      flags.dryRun && choices.length > 0 ? await ctx.use(leasesRead(deps.tracker, now)) : undefined;
    return {
      answer: asked.answer,
      jobs: planned.jobs,
      summary: {
        choices,
        saved: asked.answer.jobs,
        prefix: asked.answer.prefix,
        repository: start.repository,
        login: answer.login,
        leases,
        agentIDOf: (slot) => agentIDOf(answer.login, answer.machine, slot),
        now,
      },
    };
  });
}
