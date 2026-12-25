import { DEFAULT_CLOCK, op } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { DEFAULT_GH_BUDGET, TrackerError } from '@better-effect/zf-model';
import type { ActsFor, Command, GhBudgetConfig } from '@better-effect/zf-model';
import type {
  CallPriority,
  CiRunsPort,
  Exec,
  PauseEnds,
  TrackerMethods,
  TrackerPort,
} from '@better-effect/zf-ports';
import { githubCiRuns } from './github-ci-runs.ts';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { RemoteRefs } from './github-claim-refs.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import type { GhRun } from './gh-tools.ts';
import { ghPace } from './gh-pace.ts';
import { writeLane } from './write-lane.ts';
import { newPause } from './rate-pause.ts';
import { runnerOf } from './tracker-run.ts';
import type { RunnerInput } from './tracker-run.ts';
import { splitRun } from './user-calls.ts';
import type { AppSideInput } from './user-calls.ts';
import { graphEdit, heldReader } from './held-items.ts';
import type { HeldReader } from './held-items.ts';
import { etagStore } from './etag-file.ts';
import type { EtagMemory } from './etag-memory.ts';

export const TRACKER_LIMIT_MS = 60_000;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly remoteRefs: RemoteRefs;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly trustedLogins: readonly string[];
  readonly actsFor?: ActsFor;
  readonly app?: AppSideInput;
  readonly timeout?: number;
  readonly budget?: Pick<GhBudgetConfig, 'cacheEntries' | 'reservePercent'> &
    Partial<Pick<GhBudgetConfig, 'etagSaveMs' | 'writeGapMs' | 'createsPerHour'>>;
  readonly etagFile?: string;
  readonly now?: () => number;
}

function trustOf(input: TrackerInput): AuthorTrust {
  const { trustedLogins, actsFor } = input;
  return { trustedLogins, ...(actsFor === undefined ? {} : { actsFor }) };
}

function ciRunsOf(input: TrackerInput, run: GhRun): CiRunsPort {
  const low: GhRun = (args, options) => run(args, { ...options, priority: 'may' });
  return githubCiRuns({ run: low, repository: input.repository, trust: trustOf(input) });
}

function appLoginOf(
  input: TrackerInput,
  app: AppSideInput,
  run: GhRun,
  user: TrackerMethods['login'],
): TrackerMethods['login'] {
  return () =>
    op<{ errors: TrackerError }>('github-app-actor')(async (ctx) => {
      await ctx.use(run(['api', `repos/${input.repository}`, '--jq', '.id'], { write: false }));
      const login = await ctx.use(user());
      const actor = app.actor();
      if (actor === login) return login;
      return ctx.fail(
        new TrackerError({
          message: `github.actsFor names ${actor ?? 'nobody'}, and the user token is the login ${login}`,
          class: 'credentials-lost',
          status: undefined,
          write: false,
        }),
      );
    });
}

function userSplit(input: TrackerInput, run: GhRun, base: RunnerInput): GhRun {
  if (input.app === undefined) return run;
  return splitRun(run, runnerOf({ ...base, exec: input.app.userExec, pause: newPause() }));
}

function methodsOf(input: TrackerInput, run: GhRun, held: HeldReader): TrackerMethods {
  const { app, repository } = input;
  const base = { run, repository, trust: trustOf(input) };
  const context = app === undefined ? base : { ...base, actor: app.actor };
  const issues = githubIssues(context);
  return {
    ...issues,
    ...(app === undefined ? {} : { login: appLoginOf(input, app, run, issues.login) }),
    editComment: graphEdit(run, held, issues.editComment),
    ...githubClaimRefs({ ...context, remoteRefs: input.remoteRefs }),
    ...githubPullRequests(context),
    ...githubMergeQueue(context),
  };
}

export function trackerPort(input: TrackerInput): TrackerPort {
  const timeout = input.timeout ?? TRACKER_LIMIT_MS;
  const common = {
    command: input.command,
    bodyFolder: input.bodyFolder,
    exec: input.exec,
    timeout,
  };
  const { budget } = input;
  const pause = newPause();
  const pausing = {
    pausedUntil: pause.until,
    pauseUntil: (ends: PauseEnds): void => {
      for (const [bucket, until] of Object.entries(ends)) pause.extend(until, bucket);
    },
  };
  if (budget === undefined) {
    const plain = userSplit(input, runnerOf({ ...common, pause }), common);
    const held = heldReader(plain, input.repository, trustOf(input));
    const ciRuns = ciRunsOf(input, plain);
    return { ...methodsOf(input, plain, held), heldItems: held.heldItems, ciRuns, ...pausing };
  }
  const pace = ghPace(budget.reservePercent);
  const now = input.now ?? (() => DEFAULT_CLOCK.now());
  const store = storeOf(input, budget, now);
  const conditional = { entries: budget.cacheEntries, ...store };
  const lane = writeLane({
    gapMs: budget.writeGapMs ?? DEFAULT_GH_BUDGET.writeGapMs,
    createsPerHour: budget.createsPerHour ?? DEFAULT_GH_BUDGET.createsPerHour,
  });
  const run = userSplit(input, runnerOf({ ...common, conditional, pace, pause, lane }), {
    ...common,
    conditional: { entries: budget.cacheEntries },
    pace: ghPace(budget.reservePercent),
    lane,
  });
  const held = heldReader(run, input.repository, trustOf(input));
  const viewOf = (priority: CallPriority): TrackerMethods =>
    methodsOf(input, (args, options) => run(args, { ...options, priority }), held);
  return {
    ...methodsOf(input, run, held),
    may: viewOf('may'),
    first: viewOf('first'),
    budget: () => pace.budget(now()),
    ciRuns: ciRunsOf(input, run),
    laneReport: () => lane.report(now()),
    heldItems: held.heldItems,
    ...pausing,
    ...(store === undefined ? {} : { flush: () => void store.flush() }),
  };
}

function storeOf(
  input: TrackerInput,
  budget: NonNullable<TrackerInput['budget']>,
  now: () => number,
): { readonly memory: EtagMemory; readonly flush: () => boolean } | undefined {
  const every = budget.etagSaveMs ?? 0;
  if (input.etagFile === undefined || every <= 0 || budget.cacheEntries < 1) return undefined;
  return etagStore({ file: input.etagFile, entries: budget.cacheEntries, saveEveryMs: every, now });
}
