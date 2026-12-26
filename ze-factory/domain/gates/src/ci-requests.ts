import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { REQUEST_BRANCH_PREFIX, attempt } from '@better-effect/zf-model';
import type { RequestExecutorConfig, TrackerError } from '@better-effect/zf-model';
import type {
  CiRun,
  CiRunsPort,
  CiTextsPort,
  GitPort,
  RemoteAnswer,
  RemoteAsk,
  RemoteUnitRun,
  RequestExecutor,
  TrackerMethods,
} from '@better-effect/zf-ports';
import { requestMessageOf, requestRunsOf } from './ci-request-log.ts';
import { changesWorkflows, startedRunOf, stepIn } from './ci-trust.ts';
import type { RunTrust } from './ci-trust.ts';

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const READ_FAILURES_MAX = 3;
const WHY_LIMIT = 300;
const BRANCH_MOVED = 'remote-moved';
const TEST_STEP = 'Runner tests';
const AGENT_PARTS = 3;

export interface RequestNote {
  readonly event: 'request-remote-ended' | 'request-remote-fallback';
  readonly detail: Readonly<Record<string, string | number>>;
}

export interface CiRequestsInput {
  readonly ci: Pick<CiRunsPort, 'runsOf' | 'jobsOf'>;
  readonly texts: CiTextsPort;
  readonly git: Pick<GitPort, 'diff' | 'pushSha' | 'showFile' | 'treeCommit'>;
  readonly mainClone: string;
  readonly deleteRef: TrackerMethods['deleteRef'];
  readonly repository: string;
  readonly config: RequestExecutorConfig;
  readonly note: (note: RequestNote) => void;
}

function partOf(part: string): string {
  const safe = part.replaceAll(/[^\w-]/gu, '-');
  return /^[A-Za-z0-9]/u.test(safe) ? safe : `x${safe}`;
}

export function requestBranchOf(ask: Pick<RemoteAsk, 'agentId' | 'index' | 'issue'>): string {
  const parts = ask.agentId.split('/').map(partOf);
  const agent = Array.from({ length: AGENT_PARTS }, (_, at) => parts[at] ?? 'x');
  return `${REQUEST_BRANCH_PREFIX}${agent.join('/')}/${String(ask.index)}/issue-${String(ask.issue)}`;
}

function fallback(why: string): Extract<RemoteAnswer, { kind: 'fallback' }> {
  return { kind: 'fallback', why: why.slice(0, WHY_LIMIT) };
}

interface Made {
  readonly sha: string;
  readonly ours: string;
  readonly theirs: string | undefined;
}

type Step<A> = { readonly kind: 'go'; readonly value: A } | ReturnType<typeof fallback>;

function madeTree(input: CiRequestsInput, ask: RemoteAsk): Op<Step<Made>> {
  const { git, config } = input;
  return op('ci-request-tree')(async (ctx) => {
    const made = await ctx.use(
      attempt(git.treeCommit({ ...ask.tree, message: requestMessageOf(ask) })),
    );
    if (made.kind === 'failed') return fallback(`the tree cannot be made: ${made.error.message}`);
    const commit = made.value;
    if (commit.kind === 'conflict') return fallback('the merge of main has conflicts');
    if (commit.kind === 'refused') return fallback(`the tree cannot be made: ${commit.why}`);
    const { sha, ours, theirs } = commit;
    const files = await ctx.use(attempt(git.diff(input.mainClone, `origin/main...${sha}`, true)));
    if (files.kind === 'failed') return fallback(`the diff cannot be read: ${files.error.message}`);
    if (changesWorkflows(files.value.split(/\r?\n/u))) {
      return fallback('the tree changes a file under .github/');
    }
    const held = await ctx.use(attempt(git.showFile(sha, config.workflow)));
    if (held.kind === 'failed') {
      return fallback(`the workflow file cannot be read: ${held.error.message}`);
    }
    return held.value === undefined
      ? fallback(`the commit holds no ${config.workflow}`)
      : { kind: 'go', value: { sha, ours, theirs } };
  });
}

function dropped(input: CiRequestsInput, branch: string): Op<void> {
  return op('ci-request-drop')(async (ctx) => {
    await ctx.use(attempt(input.deleteRef(branch)));
  });
}

function sent(input: CiRequestsInput, sha: string, branch: string): Op<string | undefined> {
  return op('ci-request-send')(async (ctx) => {
    const first = await ctx.use(attempt(input.git.pushSha({ sha, branch })));
    if (first.kind === 'ok') return undefined;
    if (first.error.message !== BRANCH_MOVED) return first.error.message;
    await ctx.use(dropped(input, branch));
    const again = await ctx.use(attempt(input.git.pushSha({ sha, branch })));
    return again.kind === 'ok' ? undefined : again.error.message;
  });
}

interface Found {
  readonly runId: number;
  readonly units: readonly RemoteUnitRun[];
}

interface Watch {
  readonly trust: RunTrust;
  readonly count: number;
  run: CiRun | undefined;
}

function looked(input: CiRequestsInput, watch: Watch): Op<Step<Found> | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('ci-request-look')(async (ctx) => {
    const { trust } = watch;
    watch.run ??= startedRunOf(await ctx.use(input.ci.runsOf(trust.sha)), trust);
    if (watch.run === undefined) return undefined;
    const { id } = watch.run;
    const jobs = await ctx.use(input.ci.jobsOf(id));
    if (jobs.length === 0 || jobs.some((job) => !job.done)) return undefined;
    const found = stepIn(jobs, trust.sha, (name) => name === TEST_STEP);
    if (found?.step.conclusion !== 'success') {
      return fallback(`the run ${String(id)} has no finished tests`);
    }
    const text = await ctx.use(input.texts.jobText(found.job.id));
    const units = requestRunsOf(text, watch.count);
    return units === undefined
      ? fallback(`the log of run ${String(id)} is not whole`)
      : { kind: 'go', value: { runId: id, units } };
  });
}

function refusedNow(error: TrackerError): boolean {
  return error.refused !== undefined || error.class === 'rate-limited';
}

function waited(input: CiRequestsInput, ask: RemoteAsk, watch: Watch): Op<Step<Found>> {
  const { startSeconds, limitMinutes, pollSeconds } = input.config;
  return op('ci-request-wait')(async (ctx) => {
    const from = ctx.now();
    let failures = 0;
    for (;;) {
      if (ask.stopped()) return fallback('the run is stopped');
      await ctx.sleep(pollSeconds * SECOND_MS);
      const look = await ctx.use(attempt(looked(input, watch)));
      if (look.kind === 'ok') {
        if (look.value !== undefined) return look.value;
        failures = 0;
      } else {
        failures += 1;
        if (refusedNow(look.error) || failures >= READ_FAILURES_MAX) {
          return fallback(`the run cannot be read: ${look.error.message}`);
        }
      }
      const spent = ctx.now() - from;
      if (watch.run === undefined && spent >= startSeconds * SECOND_MS) {
        return fallback('no workflow run started in time');
      }
      if (spent >= limitMinutes * MINUTE_MS) return fallback('the workflow run is late');
    }
  });
}

function answered(input: CiRequestsInput, ask: RemoteAsk): Op<RemoteAnswer> {
  const { config, repository } = input;
  return op('ci-request')(async (ctx) => {
    const made = await ctx.use(madeTree(input, ask));
    if (made.kind === 'fallback') return made;
    const { sha, ours, theirs } = made.value;
    const branch = requestBranchOf(ask);
    const refused = await ctx.use(sent(input, sha, branch));
    if (refused !== undefined) return fallback(`the test branch was not pushed: ${refused}`);
    const trust: RunTrust = {
      sha,
      branch,
      repository,
      config: { workflow: config.workflow, reuseWorkflows: [] },
    };
    const watch: Watch = { trust, count: ask.units.length, run: undefined };
    const found = await ctx.use(waited(input, ask, watch));
    await ctx.use(dropped(input, branch));
    return found.kind === 'fallback' ? found : { kind: 'ran', ...found.value, ours, theirs };
  });
}

function noteOf(ask: RemoteAsk, answer: RemoteAnswer, waitMs: number): RequestNote {
  const detail = { issue: ask.issue, index: ask.index, units: ask.units.length, waitMs };
  return answer.kind === 'ran'
    ? { event: 'request-remote-ended', detail: { ...detail, runId: answer.runId } }
    : { event: 'request-remote-fallback', detail: { ...detail, why: answer.why } };
}

export function ciRequests(input: CiRequestsInput): RequestExecutor {
  const live = { count: 0 };
  return {
    free: () => input.config.maxRuns - live.count,
    run: (ask) =>
      op('ci-request-run')(async (ctx) => {
        if (live.count >= input.config.maxRuns) return fallback('too many runs');
        live.count += 1;
        const from = ctx.now();
        try {
          const answer = await ctx.use(answered(input, ask));
          input.note(noteOf(ask, answer, ctx.now() - from));
          return answer;
        } finally {
          live.count -= 1;
        }
      }),
  };
}
