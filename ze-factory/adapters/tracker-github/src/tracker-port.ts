import { DEFAULT_CLOCK, op } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { DEFAULT_GH_BUDGET, TrackerError } from '@better-effect/zf-model';
import type { ActsFor, Command, GhBudgetConfig, QuestionScan } from '@better-effect/zf-model';
import type {
  CallPriority,
  ChangeFeedPort,
  CiRunReads,
  CiRunsPort,
  CiTextsPort,
  Exec,
  GhRead,
  PauseEnds,
  TrackerBudget,
  TrackerMethods,
  TrackerPort,
} from '@better-effect/zf-ports';
import { githubChanges } from './github-changes.ts';
import { githubCiCancel, githubCiRuns } from './github-ci-runs.ts';
import { githubCiTexts } from './github-ci-texts.ts';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { ClaimRefsContext, RemoteRefs } from './github-claim-refs.ts';
import { claimRefWriter } from './claim-refs-by-git.ts';
import type { ClaimRefWrites } from './claim-refs-by-git.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import type { GhContext, GhRun } from './gh-tools.ts';
import { ghPace } from './gh-pace.ts';
import { writeLane } from './write-lane.ts';
import type { WriteLane } from './write-lane.ts';
import { newPause } from './rate-pause.ts';
import { roomOf, runnerOf } from './tracker-run.ts';
import type { RunnerInput } from './tracker-run.ts';
import { splitRun } from './user-calls.ts';
import type { AppSideInput } from './user-calls.ts';
import { graphEdit, heldReader } from './held-items.ts';
import type { HeldReader } from './held-items.ts';
import { batchedItems } from './held-batch.ts';
import { batchedEdits } from './edit-batch.ts';
import { etagStore } from './etag-file.ts';
import type { EtagMemory } from './etag-memory.ts';

export const TRACKER_LIMIT_MS = 60_000;
const EDIT_GAPS = 2;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly remoteRefs: RemoteRefs;
  readonly claimRefs?: ClaimRefWrites;
  readonly restAssign?: boolean;
  readonly questionScan?: QuestionScan;
  readonly questionFile?: string;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly trustedLogins: readonly string[];
  readonly actsFor?: ActsFor;
  readonly app?: AppSideInput;
  readonly timeout?: number;
  readonly budget?: Pick<GhBudgetConfig, 'cacheEntries' | 'reservePercent'> &
    Partial<
      Pick<
        GhBudgetConfig,
        | 'etagSaveMs'
        | 'writeGapMs'
        | 'createsPerHour'
        | 'claimPercent'
        | 'firstPercent'
        | 'claimCreates'
        | 'batchMs'
      >
    >;
  readonly etagFile?: string;
  readonly now?: () => number;
}

function trustOf(input: TrackerInput): AuthorTrust {
  const { trustedLogins, actsFor } = input;
  return { trustedLogins, ...(actsFor === undefined ? {} : { actsFor }) };
}

function ciRunsOf(input: TrackerInput, run: GhRun): CiRunsPort {
  const readsAt = (priority: CallPriority): CiRunReads =>
    githubCiRuns({
      run: (args, options) => run(args, { ...options, priority }),
      repository: input.repository,
      trust: trustOf(input),
    });
  const cancelRun = githubCiCancel({
    run,
    repository: input.repository,
    trust: trustOf(input),
  });
  return { ...readsAt('may'), must: readsAt('must'), cancelRun };
}

function ciTextsOf(input: TrackerInput, run: GhRun): CiTextsPort {
  const low: GhRun = (args, options) => run(args, { ...options, priority: 'may' });
  return githubCiTexts({ run: low, repository: input.repository, trust: trustOf(input) });
}

function changesOf(input: TrackerInput, run: GhRun): ChangeFeedPort {
  const first: GhRun = (args, options) => run(args, { ...options, priority: 'first' });
  return githubChanges({ run: first, repository: input.repository, trust: trustOf(input) });
}

function editOf(input: TrackerInput, run: GhRun, held: HeldReader): TrackerMethods['editComment'] {
  const context = { run, repository: input.repository, trust: trustOf(input) };
  const rest = githubIssues(context).editComment;
  const gapMs = batchMsOf(input) * EDIT_GAPS;
  return gapMs > 0
    ? batchedEdits({ run, nodeOf: held.nodeOf, rest, gapMs })
    : graphEdit(run, held, rest);
}

function batchMsOf(input: TrackerInput): number {
  return input.budget === undefined ? 0 : (input.budget.batchMs ?? DEFAULT_GH_BUDGET.batchMs);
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

function questionScanOf(input: TrackerInput): Pick<GhContext, 'questionScan'> {
  if (input.questionScan !== 'created') return {};
  const { questionFile: file } = input;
  return { questionScan: file === undefined ? {} : { file } };
}

type RefTools = Pick<ClaimRefsContext, 'writer' | 'room'>;

function methodsOf(
  input: TrackerInput,
  run: GhRun,
  editComment: TrackerMethods['editComment'],
  refs: RefTools,
): TrackerMethods {
  const { app, repository } = input;
  const restAssign = input.restAssign === true;
  const base = { run, repository, trust: trustOf(input), restAssign, ...questionScanOf(input) };
  const context = app === undefined ? base : { ...base, actor: app.actor };
  const issues = githubIssues(context);
  return {
    ...issues,
    ...(app === undefined ? {} : { login: appLoginOf(input, app, run, issues.login) }),
    editComment,
    ...githubClaimRefs({ ...context, ...refs, remoteRefs: input.remoteRefs }),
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
  const writer = claimRefWriter(input.claimRefs);
  const pausing = {
    pausedUntil: pause.until,
    pauseUntil: (ends: PauseEnds): void => {
      for (const [bucket, until] of Object.entries(ends)) pause.extend(until, bucket);
    },
  };
  if (budget === undefined) {
    const plain = userSplit(input, runnerOf({ ...common, pause }), common);
    const held = heldReader(plain, input.repository, trustOf(input));
    const heldItems = held.heldItems;
    const ciRuns = ciRunsOf(input, plain);
    const edit = editOf(input, plain, held);
    const changes = changesOf(input, plain);
    return {
      ...methodsOf(input, plain, edit, { writer, room: roomOf({ ...common, pause }) }),
      heldItems,
      ciRuns,
      ciTexts: ciTextsOf(input, plain),
      changes,
      ...pausing,
    };
  }
  const steps = {
    claimPercent: budget.claimPercent ?? DEFAULT_GH_BUDGET.claimPercent,
    firstPercent: budget.firstPercent ?? DEFAULT_GH_BUDGET.firstPercent,
  };
  const pace = ghPace(budget.reservePercent, steps);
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
    pace: ghPace(budget.reservePercent, steps),
    lane,
  });
  const refs: RefTools = { writer, room: roomOf({ ...common, pace, pause, lane }) };
  const held = heldReader(run, input.repository, trustOf(input));
  const edit = editOf(input, run, held);
  const methods = methodsOf(input, run, edit, refs);
  const { newestQuestion } = methods;
  const viewOf = (priority: CallPriority): TrackerMethods => ({
    ...methodsOf(input, (args, options) => run(args, { ...options, priority }), edit, refs),
    ...(input.questionScan === 'created' ? { newestQuestion } : {}),
  });
  return {
    ...methods,
    may: viewOf('may'),
    first: viewOf('first'),
    budget: () => withShut(pace.budget(now()), lane, now(), budget.claimCreates),
    ciRuns: ciRunsOf(input, run),
    ciTexts: ciTextsOf(input, run),
    changes: changesOf(input, run),
    laneReport: () => lane.report(now()),
    ...(batchMsOf(input) > 0 ? { ghRead: ghReadOf(run) } : {}),
    heldItems: batchedItems(held.heldItems, batchMsOf(input)),
    ...pausing,
    ...(store === undefined ? {} : { flush: () => void store.flush() }),
  };
}

function withShut(
  found: TrackerBudget | undefined,
  lane: WriteLane,
  at: number,
  creates: number = DEFAULT_GH_BUDGET.claimCreates,
): TrackerBudget | undefined {
  const writesShutMs = creates > 0 ? lane.shut(creates, at) : 0;
  return found === undefined || writesShutMs === 0 ? found : { ...found, writesShutMs };
}

function ghReadOf(run: GhRun): GhRead {
  return (args, options) => run(args, { write: false, ...options });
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
