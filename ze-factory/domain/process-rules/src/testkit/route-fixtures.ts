import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import type {
  EndedPull,
  ItemSnapshot,
  PullCheck,
  PullSnapshot,
  TrackerComment,
  TrackerReview,
} from '@better-effect/zf-model';
import { markerPrefixesOf, markersOf } from '../route-facts.ts';
import type { Marker } from '../route-facts.ts';
import { markerTextsOf } from '../markers.ts';
import { sampleIssue, sampleSnapshot, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';

export const MARKERS_MD =
  '- `claim`: `CLAIM stage=<state> worker=<agent id>`.\n' +
  '- `released`: `RELEASED stage=<state> worker=<agent id>`.\n' +
  '- `trace`: `TRACE worker=<agent id>`.\n' +
  '- `plan-ready`: `PLAN READY round=<r> planner=<id>`.\n' +
  '- `tests-ready`: `RED READY round=<r> worker=<id> model=<model> sha=<sha>`.\n' +
  '- `implementation-ready`: `GREEN READY round=<r> worker=<id> sha=<sha>`.\n' +
  '- `verified`: `VERIFIED sha=<main sha> files=<n>`.\n' +
  '- `verdict-approved`: `VERDICT: APPROVED`, then the line `ROUND: <n>`.\n' +
  '- `verdict-changes-requested`: `VERDICT: CHANGES_REQUESTED`, then the line `ROUND: <n>`.\n' +
  '- `finding-fix`: `[fix]`. A tag at the start of a finding.\n' +
  '- `dispute`: `DISPUTE round=<r> worker=<id>`.\n' +
  '- `dispute-accepted`: `DISPUTE ACCEPTED round=<r> worker=<id>`.\n' +
  '- `plan-gap`: `PLAN GAP: <files> — <why>`.\n' +
  '- `lint-plan-gap`: `PLAN GAP (lint): <files>`.\n' +
  '- `failed-check`: `CI RED <check>`.\n' +
  '- `conflict`: `MERGE CONFLICT`.\n' +
  '- `queued`: `QUEUED sha=<head sha>`.\n' +
  '- `pick`: `PICK option=<id> vendor=<vendor>`.\n' +
  '- `decided-by-models`: `DECIDED BY MODELS option=<id>`.\n' +
  '- `models-disagree`: `MODELS DISAGREE: <option> | <option>`.\n' +
  '- `question`: `QUESTION`, or a first line that is a `## Q<n>:` heading.\n' +
  '- `answer`: `ANSWER (owner, <date>): <decision>`.\n' +
  '- `tests-frozen-a-line-in-the-pr-body`: Tests frozen. `RED-SHA: <sha>`.';

export const MARKER_TEXTS = Object.freeze(markerPrefixesOf(markerTextsOf(MARKERS_MD)));
export const HEAD = 'cccccccccccccccccccccccccccccccccccccccc';
const BASE_TIME = 1797580800000;

export function stampOf(minutes: number): string {
  return new Date(BASE_TIME + minutes * 60_000).toISOString();
}

export function comment(id: number, body: string, minutes = id): TrackerComment {
  const at = stampOf(minutes);
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

export function review(id: number, body: string, minutes = id): TrackerReview {
  return {
    id,
    author: 'octo',
    state: 'COMMENTED',
    commitId: HEAD,
    body,
    submittedAt: stampOf(minutes),
    url: `https://example.test/r/${String(id)}`,
    trusted: true,
  };
}

export function check(name: string, status: string, runNumber: number | null = null): PullCheck {
  return {
    name,
    status,
    link: `https://example.test/runs/${String(runNumber)}`,
    runId: runNumber,
  };
}

export function pullOf(patch: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    number: 41,
    title: 'the pull',
    url: 'https://example.test/pull/41',
    body: '',
    draft: false,
    state: 'open',
    mergeable: 'true',
    mergeState: 'clean',
    branch: 'issue-12',
    headSha: HEAD,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
    ...patch,
  };
}

export interface ItemSeed {
  readonly labels?: readonly string[];
  readonly state?: 'open' | 'closed';
  readonly issueComments?: readonly TrackerComment[];
  readonly pullComments?: readonly TrackerComment[];
  readonly pull?: PullSnapshot;
  readonly endedPull?: EndedPull;
}

export function endedOf(patch: Partial<EndedPull> = {}): EndedPull {
  return {
    number: 40,
    state: 'closed',
    closedAt: stampOf(50),
    headRepository: SAMPLE_REPOSITORY,
    crossRepository: false,
    ...patch,
  };
}

export function itemOf(seed: ItemSeed = {}): ItemSnapshot {
  return sampleSnapshot({
    issue: sampleIssue({
      number: 12,
      labels: seed.labels ?? ['stage:plan'],
      state: seed.state ?? 'open',
    }),
    issueComments: seed.issueComments ?? [],
    pullComments: seed.pullComments ?? [],
    pull: seed.pull,
    ...(seed.endedPull === undefined ? {} : { endedPull: seed.endedPull }),
  });
}

export function markersFor(snapshot: ItemSnapshot): readonly Marker[] {
  return markersOf(MARKER_TEXTS, snapshot);
}

export const REPOSITORY = SAMPLE_REPOSITORY;

export function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

export function failureOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}
