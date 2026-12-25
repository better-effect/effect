import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { HeldItem, HeldItems } from '@better-effect/zf-ports';
import { claimLine } from '@better-effect/zf-process-rules';
import {
  SAMPLE_ISSUE,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_TIME,
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleRun,
} from '@better-effect/zf-testkit';
import { ownershipGate } from '../src/effect-own.ts';
import { BUDGETS } from '../src/testkit/effects-bench.ts';

type Answer = 'own' | 'other' | 'fail' | 'missing' | 'long';

function claim(id: number, runID: string, at: string): TrackerComment {
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body: claimLine({
      stage: 'plan',
      worker: 'octo/mbp/w',
      model: 'm',
      leaseUntil: '2026-12-18T11:00:00Z',
      step: 'claim-an-item',
      head: undefined,
      run: runID,
    }),
    trusted: true,
  };
}

const OWN = claim(1000, SAMPLE_RUN, '2026-12-18T09:00:00Z');
const OTHER = claim(1001, 'octo/mbp/other@20261218T093000Z', '2026-12-18T09:30:00Z');

function graphOf(answer: Answer): HeldItems {
  const comments: Record<Answer, readonly TrackerComment[] | undefined> = {
    own: [OWN],
    other: [OWN, OTHER],
    fail: [],
    missing: [],
    long: undefined,
  };
  const item: HeldItem = {
    issue: sampleIssue({ number: SAMPLE_ISSUE }),
    comments: comments[answer],
  };
  return answer === 'missing' ? new Map() : new Map([[SAMPLE_ISSUE, item]]);
}

function depsOf(answer: Answer, rest: readonly TrackerComment[]) {
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: SAMPLE_ISSUE })],
      comments: { [SAMPLE_ISSUE]: [...rest] },
      refs: [`refs/heads/claim/plan-${String(SAMPLE_ISSUE)}`],
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  let queries = 0;
  const heldItems = (): Op<HeldItems, TrackerError> => async () => {
    queries += 1;
    if (answer !== 'fail') return Promise.resolve(ok(graphOf(answer)));
    const error = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });
    return Promise.resolve({ kind: 'failure' as const, error });
  };
  const deps = {
    tracker: { ...fake, heldItems },
    git: fakeGit({ remote: { 'origin/main': 'a'.repeat(40) } }),
    budgets: BUDGETS,
    clock: { now: () => SAMPLE_TIME },
    wait: () => 0,
  };
  const restReads = (): number => fake.calls.filter((call) => call.method === 'comments').length;
  return { deps, restReads, queries: () => queries };
}

async function gateOf(
  answer: Answer,
  rest: readonly TrackerComment[] = [OWN],
): Promise<{
  readonly kind: string;
  readonly restReads: number;
  readonly queries: number;
}> {
  const { deps, restReads, queries } = depsOf(answer, rest);
  const got = await run(ownershipGate(deps, sampleRun()));
  return {
    kind: got.kind === 'ok' ? got.value.kind : got.kind,
    restReads: restReads(),
    queries: queries(),
  };
}

describe('the ownership gate through GraphQL: unit tests generated from this BDD description: Given a run that holds a claim and a tracker that reads an item and all its comments in one GraphQL query, When the runner proves ownership before a write, Then the gate reads fresh through one query with no REST read, another holder with a newer claim is still seen, and a failed query, a partial answer with no item or more than 100 comments read the comments through REST', () => {
  it('[GTG-01] the own newest claim is verified through one fresh query and no REST read (valid)', async () => {
    expect(await gateOf('own')).toStrictEqual({ kind: 'verified', restReads: 0, queries: 1 });
  });

  it('[GTG-02] a newer claim of another run in the query answer ends the gate as lost (invalid)', async () => {
    expect(await gateOf('other')).toStrictEqual({ kind: 'lost', restReads: 0, queries: 1 });
  });

  it('[GTG-03] a failed query, a missing item or more than 100 comments read REST, and REST still sees another holder (exceptional)', async () => {
    for (const answer of ['fail', 'missing', 'long'] as const) {
      expect(await gateOf(answer)).toStrictEqual({ kind: 'verified', restReads: 1, queries: 1 });
      expect((await gateOf(answer, [OWN, OTHER])).kind).toBe('lost');
    }
  });
});
