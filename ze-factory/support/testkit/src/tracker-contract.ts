import type { Clock } from '@better-effect/kernel';
import type { PullSnapshot } from '@better-effect/zf-model';
import type {
  ClaimRefsPort,
  IssueTrackerPort,
  MergeQueuePort,
  PullRequestPort,
  TrackerConcern,
  TrackerPort,
} from '@better-effect/zf-ports';
import { fakeTracker } from './fake-tracker.ts';
import { sampleIssue } from './fixtures.ts';
import { issueContract } from './tracker-contract-issues.ts';
import { pullContract, queueContract } from './tracker-contract-pulls.ts';
import { refsContract } from './tracker-contract-refs.ts';
import type { ContractCase, ContractKnown, ContractRig } from './tracker-contract-types.ts';

export interface TrackerContracts {
  readonly issues: readonly ContractCase<IssueTrackerPort>[];
  readonly claimRefs: readonly ContractCase<ClaimRefsPort>[];
  readonly pullRequests: readonly ContractCase<PullRequestPort>[];
  readonly mergeQueue: readonly ContractCase<MergeQueuePort>[];
}

const KNOWN_ISSUE = 7;
const KNOWN_PULL = 9;
const MISSING = 4040;
const FREE_BRANCH = 'contract-free-branch';

export function contractKnown(): ContractKnown {
  return { issue: KNOWN_ISSUE, pull: KNOWN_PULL, freeBranch: FREE_BRANCH, missing: MISSING };
}

export function trackerContractCases(): TrackerContracts &
  Record<TrackerConcern, readonly unknown[]> {
  return {
    issues: issueContract(),
    claimRefs: refsContract(),
    pullRequests: pullContract(),
    mergeQueue: queueContract(),
  };
}

export interface ListedContract extends ContractCase<TrackerPort> {
  readonly concern: TrackerConcern;
}

export function trackerContractList(): readonly ListedContract[] {
  const suites = trackerContractCases();
  const listed = (
    concern: TrackerConcern,
    cases: readonly ContractCase<TrackerPort>[],
  ): readonly ListedContract[] => cases.map((contract) => ({ ...contract, concern }));
  return [
    ...listed('issues', suites.issues),
    ...listed('claimRefs', suites.claimRefs),
    ...listed('pullRequests', suites.pullRequests),
    ...listed('mergeQueue', suites.mergeQueue),
  ];
}

function knownPull(): PullSnapshot {
  return {
    number: KNOWN_PULL,
    title: 'known pull',
    url: `https://github.com/octo/repo/pull/${String(KNOWN_PULL)}`,
    body: 'text',
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(KNOWN_ISSUE)}`,
    headSha: 'c'.repeat(40),
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

export function fakeContractRig(clock: Clock): ContractRig<TrackerPort> {
  const tracker = fakeTracker(
    {
      repository: 'octo/repo',
      login: 'octo',
      issues: [sampleIssue({ number: KNOWN_ISSUE, labels: ['state:plan'] })],
      pulls: [knownPull()],
    },
    clock,
  );
  return {
    port: tracker,
    known: contractKnown(),
    breakNext: (method) => {
      tracker.failNext(method, 'outage');
    },
    malformNext: (method) => {
      tracker.failNext(method, 'unrecognized');
    },
  };
}
