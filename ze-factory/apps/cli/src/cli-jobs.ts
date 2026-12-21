import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { MachineReport } from './checks.ts';
import { askJobs } from './choose-jobs.ts';
import type { JobsAsked } from './choose-jobs.ts';
import type { AskDeps } from './ask-kit.ts';
import type {
  CheckFailed,
  StateError,
  Answer,
  DirectorConfig,
  Flags,
} from '@better-effect/zf-model';
import { leasesOf, jobIntervals } from '@better-effect/zf-jobs';
import type { JobLease } from '@better-effect/zf-jobs';
import { agentIDOf } from '@better-effect/zf-model';
import type { DirectorFiles, IssueTrackerPort } from '@better-effect/zf-ports';
import type { JobSummaryInput } from './summary.ts';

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
}
export interface JobsRead {
  readonly answer: Answer;
  readonly summary: JobSummaryInput | undefined;
}

function leasesRead(tracker: IssueTrackerPort, now: number): Op<readonly JobLease[] | undefined> {
  return op('read-job-leases')(async (ctx) => {
    const log = await ctx.use(settle(tracker.sweepLog()));
    if (log.kind !== 'ok' || log.value === undefined) return undefined;
    const comments = await ctx.use(settle(tracker.comments(log.value.number)));
    return comments.kind === 'ok' ? leasesOf(comments.value, log.value.number, now) : undefined;
  });
}

export function readJobs(start: JobStart, deps: JobDeps): Op<JobsRead, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-jobs')(async (ctx) => {
    const { flags, answer } = start;
    if (flags.jobs.length === 0 && answer.jobs.length === 0) return { answer, summary: undefined };
    const limits = await ctx.use(
      deps.files.readText(path.join(start.mainClone, start.config.limitsFile)),
    );
    const asked: JobsAsked = await ctx.use(
      askJobs(
        {
          jobs: flags.jobs,
          answer,
          usable: start.report.usable,
          setup: flags.setup,
          minutes: jobIntervals(limits ?? '').minutes,
        },
        deps.ask,
      ),
    );
    const now = deps.ask.now();
    const leases =
      flags.dryRun && asked.choices.length > 0
        ? await ctx.use(leasesRead(deps.tracker, now))
        : undefined;
    return {
      answer: asked.answer,
      summary: {
        choices: asked.choices,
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
