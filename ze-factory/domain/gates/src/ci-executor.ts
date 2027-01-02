import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, serialLock } from '@better-effect/zf-model';
import type { GateExecutorConfig, SerialLock, TrackerError } from '@better-effect/zf-model';
import type {
  CiJob,
  CiRun,
  CiRunReads,
  GateAnswer,
  GateAsk,
  GateExecutor,
  GitPort,
  TrackerMethods,
} from '@better-effect/zf-ports';
import { lossOf, runCancelled } from './ci-lost.ts';
import type { CancelInput, Fallback, Loss } from './ci-lost.ts';
import {
  GATE_STEP_PREFIX,
  changesWorkflows,
  covers,
  gateBranchOf,
  holdsStep,
  onlyOwnStep,
  reusedRunOf,
  sectionOf,
  startedRunOf,
  stepIn,
} from './ci-trust.ts';
import type { RunTrust } from './ci-trust.ts';

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const READ_FAILURES_MAX = 3;
const FRESH_PART = 0.5;
const WHY_LIMIT = 300;
const BRANCH_MOVED = 'remote-moved';

export interface CiExecutorInput extends CancelInput {
  readonly ci: CiRunReads;
  readonly git: Pick<GitPort, 'diff' | 'head' | 'pushSha' | 'showFile'>;
  readonly deleteRef: TrackerMethods['deleteRef'];
  readonly repository: string;
  readonly config: GateExecutorConfig;
}

interface Seen {
  readonly at: number;
  readonly jobs: readonly CiJob[];
}

interface Stand {
  readonly trust: RunTrust;
  readonly source: 'started' | 'reused';
  readonly startBy: number;
  readonly deadline: number;
  readonly reads: SerialLock;
  run: CiRun | undefined;
  jobs: readonly CiJob[] | undefined;
  lost: Loss | undefined;
  seen: Seen | undefined;
}

interface Item {
  readonly lock: SerialLock;
  readonly opened: Map<string, Opened>;
}

type Opened = { readonly kind: 'stand'; readonly stand: Stand } | Fallback;

function fallback(why: string): Fallback {
  return { kind: 'fallback', why: why.slice(0, WHY_LIMIT) };
}

function refusedNow(error: TrackerError): boolean {
  return error.refused !== undefined || error.class === 'rate-limited';
}

function sentTo(input: CiExecutorInput, trust: RunTrust): Op<string | undefined> {
  return op('ci-gate-send')(async (ctx) => {
    const { sha, branch } = trust;
    const first = await ctx.use(attempt(input.git.pushSha({ sha, branch })));
    if (first.kind === 'ok') return undefined;
    if (first.error.message !== BRANCH_MOVED) return first.error.message;
    await ctx.use(attempt(input.deleteRef(branch)));
    const again = await ctx.use(attempt(input.git.pushSha({ sha, branch })));
    return again.kind === 'ok' ? undefined : again.error.message;
  });
}

function pushed(input: CiExecutorInput, trust: RunTrust): Op<string | undefined> {
  return op('ci-gate-push')(async (ctx) => {
    const { sha } = trust;
    const held = await ctx.use(attempt(input.git.showFile(sha, input.config.workflow)));
    if (held.kind === 'failed') return `the workflow file cannot be read: ${held.error.message}`;
    if (held.value === undefined) return `the commit holds no ${input.config.workflow}`;
    const refused = await ctx.use(sentTo(input, trust));
    return refused === undefined ? undefined : `the gate branch was not pushed: ${refused}`;
  });
}

function opened(input: CiExecutorInput, ask: GateAsk, sha: string): Op<Opened> {
  return op('ci-gate-open')(async (ctx) => {
    const { config, repository } = input;
    const files = await ctx.use(
      attempt(input.git.diff(ask.worktree, `origin/main...${sha}`, true)),
    );
    if (files.kind === 'failed') return fallback(`the diff cannot be read: ${files.error.message}`);
    if (changesWorkflows(files.value.split(/\r?\n/u))) {
      return fallback('the branch changes a file under .github/');
    }
    const trust: RunTrust = { sha, branch: gateBranchOf(ask), repository, config };
    const runs = await ctx.use(attempt(input.ci.runsOf(sha)));
    if (runs.kind === 'failed') return fallback(`the runs cannot be read: ${runs.error.message}`);
    const started = startedRunOf(runs.value, trust);
    const reused = started === undefined ? reusedRunOf(runs.value, trust) : undefined;
    const run = started ?? reused;
    if (run === undefined) {
      const lost = await ctx.use(pushed(input, trust));
      if (lost !== undefined) return fallback(lost);
    }
    const now = ctx.now();
    return {
      kind: 'stand',
      stand: {
        trust,
        source: reused === undefined ? 'started' : 'reused',
        startBy: now + config.startSeconds * SECOND_MS,
        deadline: now + config.limitMinutes * MINUTE_MS,
        reads: serialLock(),
        run,
        jobs: undefined,
        lost: undefined,
        seen: undefined,
      },
    };
  });
}

function failedAnswer(
  input: CiExecutorInput,
  ask: GateAsk,
  found: { readonly run: CiRun; readonly job: CiJob },
): Op<GateAnswer> {
  return op('ci-gate-failed')(async (ctx) => {
    const text = await ctx.use(attempt(input.ci.jobLog(found.job.id)));
    if (text.kind === 'failed') return fallback(`the log cannot be read: ${text.error.message}`);
    const log = sectionOf(text.value, ask.step, ask.worktree);
    return log.trim() === ''
      ? fallback(`the log of run ${String(found.run.id)} has no section of ${ask.step}`)
      : { kind: 'ran', code: 1, log, runId: found.run.id, source: 'started' };
  });
}

function matcherOf(ask: GateAsk, source: Stand['source']): (name: string) => boolean {
  return source === 'started'
    ? (name) => name === `${GATE_STEP_PREFIX}${ask.step}`
    : (name) => covers(name, ask.command);
}

function judged(
  input: CiExecutorInput,
  ask: GateAsk,
  stand: Stand & { readonly run: CiRun },
  jobs: readonly CiJob[],
): Op<GateAnswer | undefined> {
  return op('ci-gate-judged')(async (ctx) => {
    const { run, source, trust } = stand;
    const found = stepIn(jobs, trust.sha, matcherOf(ask, source));
    if (found === undefined) {
      const ended = jobs.length > 0 && jobs.every((job) => job.done);
      return ended ? fallback(`run ${String(run.id)} has no step for ${ask.step}`) : undefined;
    }
    const { job, step } = found;
    if (!step.done) {
      return job.done ? fallback(`the step of ${ask.step} did not end`) : undefined;
    }
    if (step.conclusion === 'success') {
      return { kind: 'ran', code: 0, log: '', runId: run.id, source };
    }
    if (step.conclusion !== 'failure' || source === 'reused') {
      return fallback(`the step of ${ask.step} in run ${String(run.id)} is ${step.conclusion}`);
    }
    return job.done ? await ctx.use(failedAnswer(input, ask, { run, job })) : undefined;
  });
}

function hasRun(stand: Stand): stand is Stand & { readonly run: CiRun } {
  return stand.run !== undefined;
}

type Look =
  | { readonly kind: 'read'; readonly answer: GateAnswer | undefined }
  | { readonly kind: 'unread'; readonly error: TrackerError };

type JobsRead =
  | { readonly kind: 'ok'; readonly value: readonly CiJob[] }
  | { readonly kind: 'failed'; readonly error: TrackerError };

function jobsRead(input: CiExecutorInput, stand: Stand, run: CiRun): Op<JobsRead> {
  const { shareReads = false, pollSeconds } = input.config;
  if (!shareReads) return attempt(input.ci.jobsOf(run.id));
  return stand.reads.run(
    op('ci-gate-shared-read')(async (ctx): Promise<JobsRead> => {
      const { seen } = stand;
      if (seen !== undefined && ctx.now() - seen.at < pollSeconds * SECOND_MS * FRESH_PART) {
        return { kind: 'ok', value: seen.jobs };
      }
      const jobs = await ctx.use(attempt(input.ci.jobsOf(run.id)));
      if (jobs.kind === 'ok') stand.seen = { at: ctx.now(), jobs: jobs.value };
      return jobs;
    }),
  );
}

function looked(input: CiExecutorInput, ask: GateAsk, stand: Stand): Op<Look> {
  return op('ci-gate-look')(async (ctx) => {
    if (!hasRun(stand)) {
      const runs = await ctx.use(attempt(input.ci.runsOf(stand.trust.sha)));
      if (runs.kind === 'failed') return { kind: 'unread', error: runs.error };
      stand.run = startedRunOf(runs.value, stand.trust);
    }
    if (!hasRun(stand)) return { kind: 'read', answer: undefined };
    if (stand.seen !== undefined) {
      const known = await ctx.use(judged(input, ask, stand, stand.seen.jobs));
      if (known !== undefined) return { kind: 'read', answer: known };
    }
    const jobs = await ctx.use(jobsRead(input, stand, stand.run));
    if (jobs.kind === 'failed') return { kind: 'unread', error: jobs.error };
    stand.jobs = jobs.value;
    return { kind: 'read', answer: await ctx.use(judged(input, ask, stand, jobs.value)) };
  });
}

function lateChecked(input: CiExecutorInput, ask: GateAsk, stand: Stand): Op<void> {
  return op('ci-gate-late')(async (ctx) => {
    const { startNeedsJob = false, cancelLostRuns = false } = input.config;
    const loss = stand.lost === undefined ? lossOf(stand, startNeedsJob, ctx.now()) : undefined;
    if (loss === undefined) return;
    stand.lost = loss;
    if (!cancelLostRuns || stand.source === 'reused' || stand.run === undefined) return;
    await ctx.use(runCancelled(input, ask, stand.run.id, loss.why));
  });
}

function waited(input: CiExecutorInput, ask: GateAsk, stand: Stand): Op<GateAnswer> {
  return op('ci-gate-wait')(async (ctx) => {
    if (stand.lost !== undefined) return fallback(stand.lost.why);
    let failures = 0;
    while (stand.lost === undefined) {
      if (ask.stopped()) return fallback('the run is stopped');
      const look = await ctx.use(looked(input, ask, stand));
      if (look.kind === 'read') {
        if (look.answer !== undefined) return look.answer;
        failures = 0;
      } else {
        failures += 1;
        if (refusedNow(look.error) || failures >= READ_FAILURES_MAX) {
          stand.lost = { why: `the run cannot be read: ${look.error.message}` };
        }
      }
      await ctx.use(lateChecked(input, ask, stand));
      if (stand.lost === undefined) await ctx.sleep(input.config.pollSeconds * SECOND_MS);
    }
    return { ...stand.lost, ...fallback(stand.lost.why) };
  });
}

function openedOnce(input: CiExecutorInput, ask: GateAsk, sha: string, item: Item): Op<Opened> {
  return item.lock.run(
    op('ci-gate-open-once')(async (ctx) => {
      const found = item.opened.get(sha) ?? (await ctx.use(opened(input, ask, sha)));
      item.opened.set(sha, found);
      return found;
    }),
  );
}

function noOwnStep(input: CiExecutorInput, ask: GateAsk, sha: string): Op<string | undefined> {
  return op('ci-gate-own-step')(async (ctx) => {
    const { workflow } = input.config;
    const held = await ctx.use(attempt(input.git.showFile(sha, workflow)));
    if (held.kind === 'failed' || held.value === undefined) return undefined;
    return holdsStep(held.value, ask.step)
      ? undefined
      : `the ${workflow} of the commit has no step for ${ask.step}`;
  });
}

function answered(input: CiExecutorInput, ask: GateAsk, sha: string, item: Item): Op<GateAnswer> {
  return op('ci-gate-answered')(async (ctx) => {
    const own = onlyOwnStep(ask.command);
    const lacking = own ? await ctx.use(noOwnStep(input, ask, sha)) : undefined;
    if (lacking !== undefined) return fallback(lacking);
    const found = await ctx.use(openedOnce(input, ask, sha, item));
    if (found.kind === 'fallback') return found;
    if (own && found.stand.source === 'reused') {
      return fallback(`the run of the PR has no step that answers ${ask.step}`);
    }
    return ctx.use(waited(input, ask, found.stand));
  });
}

export function ciExecutor(input: CiExecutorInput): GateExecutor {
  const items = new Map<string, Item>();
  const keyOf = (item: Pick<GateAsk, 'stage' | 'issue'>): string =>
    `${item.stage}/${String(item.issue)}`;
  return {
    run: (ask) =>
      op('ci-gate')(async (ctx) => {
        if (!input.config.ciGates.includes(ask.gate)) return { kind: 'not-asked' };
        const head = await ctx.use(attempt(input.git.head(ask.worktree)));
        if (head.kind === 'failed') return fallback(`the head is unread: ${head.error.message}`);
        const item = items.get(keyOf(ask)) ?? { lock: serialLock(), opened: new Map() };
        items.set(keyOf(ask), item);
        return ctx.use(answered(input, ask, head.value, item));
      }),
    close: (item) =>
      op('ci-gate-close')(async (ctx) => {
        items.delete(keyOf(item));
        if (input.config.ciGates.length > 0)
          await ctx.use(attempt(input.deleteRef(gateBranchOf(item))));
      }),
  };
}
