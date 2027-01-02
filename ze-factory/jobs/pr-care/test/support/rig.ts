import { panic, run } from '@better-effect/kernel';
import { isArray } from '@better-effect/kernel/guards';
import type { JobPass, PassPlan } from '@better-effect/zf-job-contract';
import { boardPull, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type {
  Blocker,
  BoardIssue,
  BoardPull,
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
} from '@better-effect/zf-model';
import {
  FAKE_TREE,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeGit,
  fakeTracker,
  sampleIssue,
  samplePull,
} from '@better-effect/zf-testkit';
import type { FakeGit, FakeTracker } from '@better-effect/zf-testkit';
import { prCareJob } from '../../src/job.ts';

export const MAIN = 'f'.repeat(40);
export const NOW: string = new Date(SAMPLE_TIME).toISOString();
export const WRITTEN = 'Written by the job `pr-care` of the runner.';
export const headOf = (pr: number): string => pr.toString(16).padStart(40, '0');

export interface PullSeed {
  readonly number: number;
  readonly body: string;
  readonly branch?: string;
  readonly files?: readonly string[];
  readonly conflict?: boolean;
  readonly fork?: boolean;
  readonly stranger?: boolean;
  readonly base?: string | null;
  readonly behind?: number;
  readonly commits?: readonly string[];
  readonly remote?: string;
  readonly fresh?: Partial<PullSnapshot>;
}

export interface IssueSeed {
  readonly number: number;
  readonly labels?: readonly string[];
  readonly title?: string;
  readonly body?: string;
  readonly closed?: boolean;
  readonly fresh?: Partial<IssueSnapshot>;
}

export interface Seed {
  readonly pulls: readonly PullSeed[];
  readonly issues?: readonly IssueSeed[];
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly blockers?: Readonly<Record<number, readonly Blocker[]>>;
  readonly refs?: readonly string[];
  readonly parents?: Readonly<Record<string, readonly string[]>>;
}

export function commentOf(body: string, trusted = true, at = NOW): TrackerComment {
  return {
    id: 1,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/7#issuecomment-1`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted,
  };
}

const branchOf = (pull: PullSeed): string => pull.branch ?? `work-${String(pull.number)}`;

function trackerPullOf(pull: PullSeed): PullSnapshot {
  return samplePull(pull.number, {
    body: pull.body,
    branch: branchOf(pull),
    headSha: headOf(pull.number),
    trusted: pull.stranger !== true,
    ...pull.fresh,
  });
}

function boardPullOf(pull: PullSeed): BoardPull {
  const base = pull.base === undefined ? 'main' : pull.base;
  return {
    ...boardPull(pull.number, pull.number),
    branch: branchOf(pull),
    headSha: headOf(pull.number),
    body: pull.body,
    updatedAt: NOW,
    sameRepository: pull.fork !== true,
    trusted: pull.stranger !== true,
    ...(base === null ? {} : { baseBranch: base }),
    signals: { failed: false, running: false, approved: false, conflict: pull.conflict === true },
  };
}

function gitOf(seed: Seed, clone: string): FakeGit {
  const { pulls } = seed;
  return fakeGit({
    remote: {
      'origin/main': MAIN,
      ...Object.fromEntries(pulls.map((p) => [branchOf(p), p.remote ?? headOf(p.number)])),
    },
    mergeChecks: Object.fromEntries(
      pulls
        .filter((p) => p.conflict === true)
        .map((p) => [
          `origin/main|${headOf(p.number)}`,
          { kind: 'conflict' as const, tree: FAKE_TREE, files: ['src/a.ts'] },
        ]),
    ),
    changedBy: Object.fromEntries(
      pulls.map((p) => [`origin/main..${FAKE_TREE}`, p.files ?? ['src/a.ts']]),
    ),
    ranges: Object.fromEntries(
      pulls.map((p) => [`${clone} ${headOf(p.number)}..origin/main`, p.behind ?? 0]),
    ),
    commitLists: Object.fromEntries(
      pulls.map((p) => [`${clone}|${headOf(p.number)}|origin/main|false`, p.commits ?? []]),
    ),
    ...(seed.parents === undefined ? {} : { parents: seed.parents }),
  });
}

export interface Rig extends JobPortsKit {
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
}

export function rig(seed: Seed): Rig {
  const kit = jobPortsKit({
    job: 'pr-care',
    rights: ['return-code-review'],
    config: { processFolder: 'ai-sdlc', processEntry: 'AGENTS.md', jobsFolder: 'ze-factory/jobs' },
    limitsText: '- `stale-pr`: A PR is stale after 2 hours without activity.',
  });
  const issues = seed.issues ?? [];
  const tracker: FakeTracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: issues.map((issue) =>
        sampleIssue({
          number: issue.number,
          title: issue.title ?? 'An item',
          labels: issue.labels ?? ['stage:code-review'],
          state: issue.closed === true ? 'closed' : 'open',
          body: issue.body ?? '',
          ...issue.fresh,
        }),
      ),
      pulls: seed.pulls.map(trackerPullOf),
      ...(seed.comments === undefined ? {} : { comments: seed.comments }),
      ...(seed.blockers === undefined ? {} : { blockers: seed.blockers }),
      ...(seed.refs === undefined ? {} : { refs: seed.refs }),
    },
    kit.clock,
  );
  const git = gitOf(seed, kit.ports.setup.mainClone);
  kit.board.pulls = seed.pulls.map(boardPullOf);
  kit.board.issues = issues
    .filter((issue) => issue.closed !== true)
    .map((issue): BoardIssue => ({
      number: issue.number,
      title: issue.title ?? 'An item',
      labels: issue.labels ?? ['stage:code-review'],
      createdAt: NOW,
      updatedAt: NOW,
      body: issue.body ?? '',
      blockedBy: 0,
      blocking: 0,
    }));
  return { ...kit, ports: { ...kit.ports, tracker, git }, tracker, git };
}

export async function passOf(r: Rig, pass: JobPass = r.pass): Promise<PassPlan> {
  const done = await run(prCareJob.prepare(r.ports, pass), {});
  if (done.kind !== 'ok') return panic(new Error(`the pass ended ${done.kind}`));
  return done.value;
}

export interface Row {
  readonly number: number;
  readonly facts: readonly string[];
}

const isRows = (value: unknown): value is readonly Row[] => isArray(value);

export function factsOfRow(plan: PassPlan, pr: number): readonly string[] {
  if (plan.kind !== 'done') return panic(plan);
  const value: unknown = plan.files?.[0]?.value;
  return isRows(value) ? (value.find((row) => row.number === pr)?.facts ?? []) : panic(value);
}

export const summaryText = (plan: PassPlan): string => (plan.kind === 'done' ? plan.summary : '');

const WRITES = Object.freeze([
  'postComment',
  'editComment',
  'deleteComment',
  'swapLabel',
  'addLabel',
  'removeLabel',
  'labelPull',
  'closeIssue',
  'editIssueBody',
  'editPullBody',
  'updateBranch',
]);

export interface Write {
  readonly method: string;
  readonly args: readonly unknown[];
}

export const writesOf = (r: Rig, method?: string): readonly Write[] =>
  r.tracker.calls
    .filter((call) =>
      method === undefined ? WRITES.includes(call.method) : call.method === method,
    )
    .map((call) => ({ method: call.method, args: call.args }));
