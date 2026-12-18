import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import type {
  ItemSnapshot,
  PullCheck,
  PullSnapshot,
  TrackerComment,
  TrackerReview,
} from '../../../agent-director/src/documents.ts';
import { markerPrefixesOf, markersOf } from '../../../agent-director/src/route-facts.ts';
import type { Marker } from '../../../agent-director/src/route-facts.ts';
import { markerTextsOf } from '../../../agent-director/src/markers.ts';
import { sampleIssue, sampleSnapshot, SAMPLE_REPOSITORY } from './fixtures.ts';

export const MARKERS_MD = [
  '- `claim`: `CLAIM stage=<state> worker=<agent id>`.',
  '- `released`: `RELEASED stage=<state> worker=<agent id>`.',
  '- `trace`: `TRACE worker=<agent id>`.',
  '- `plan-ready`: `PLAN READY round=<r> planner=<id>`.',
  '- `tests-ready`: `RED READY round=<r> worker=<id> model=<model> sha=<sha>`.',
  '- `implementation-ready`: `GREEN READY round=<r> worker=<id> sha=<sha>`.',
  '- `verified`: `VERIFIED sha=<main sha> files=<n>`.',
  '- `verdict-approved`: `VERDICT: APPROVED`, then the line `ROUND: <n>`.',
  '- `verdict-changes-requested`: `VERDICT: CHANGES_REQUESTED`, then the line `ROUND: <n>`.',
  '- `finding-fix`: `[fix]`. A tag at the start of a finding.',
  '- `dispute`: `DISPUTE round=<r> worker=<id>`.',
  '- `dispute-accepted`: `DISPUTE ACCEPTED round=<r> worker=<id>`.',
  '- `plan-gap`: `PLAN GAP: <files> — <why>`.',
  '- `lint-plan-gap`: `PLAN GAP (lint): <files>`.',
  '- `failed-check`: `CI RED <check>`.',
  '- `conflict`: `MERGE CONFLICT`.',
  '- `queued`: `QUEUED sha=<head sha>`.',
  '- `pick`: `PICK option=<id> vendor=<vendor>`.',
  '- `decided-by-models`: `DECIDED BY MODELS option=<id>`.',
  '- `models-disagree`: `MODELS DISAGREE: <option> | <option>`.',
  '- `question`: `QUESTION`, or a first line that is a `## Q<n>:` heading.',
  '- `answer`: `ANSWER (owner, <date>): <decision>`.',
  '- `tests-frozen-a-line-in-the-pr-body`: Tests frozen. `RED-SHA: <sha>`.',
].join('\n');

export const MARKER_TEXTS = markerPrefixesOf(markerTextsOf(MARKERS_MD));
export const HEAD = 'c'.repeat(40);
const BASE_TIME = Date.UTC(2026, 11, 18, 8, 0, 0);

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
