import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect, TrackerComment } from '../agent-director/src/documents.ts';
import { repairDependencyGap } from '../agent-director/src/claim-io.ts';
import { readBack } from '../agent-director/src/effect-back.ts';
import type { WriteJob } from '../agent-director/src/effect-types.ts';
import { writeEffect } from '../agent-director/src/effect-write.ts';
import { rig } from './support/agent-director/claim-rig.ts';
import { LOGIN, seedBench } from './support/agent-director/effects-bench.ts';
import type { BenchSeed } from './support/agent-director/effects-bench.ts';
import {
  SAMPLE_ISSUE,
  SAMPLE_RUN,
  SAMPLE_SHA,
  sampleIssue,
} from './support/agent-director/fixtures.ts';

const HEAD = 'd'.repeat(40);
const PICK_BODY = `PICK option=a vendor=claude model=m run=${SAMPLE_RUN} order=1 confidence=high: because`;

function pullOf(checks: readonly { name: string; status: string }[], headSha = HEAD) {
  return {
    number: 7,
    title: 't',
    url: 'https://example.test/pull/7',
    body: '',
    draft: false,
    state: 'open' as const,
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha,
    checks: checks.map((check) => ({ ...check, link: '', runId: null })),
    reviews: [],
    reviewComments: [],
  };
}

function jobOf(seed: BenchSeed, effect: ResultEffect, patch: Partial<WriteJob> = {}): WriteJob {
  const bench = seedBench(seed);
  return {
    d: bench.deps,
    i: bench.input,
    index: 0,
    effect,
    body: '',
    refs: { issues: new Map(), urls: new Map() },
    pull: 7,
    prHead: HEAD,
    ...patch,
  };
}

async function back(job: WriteJob) {
  const result = await run(readBack(job));
  return result.kind === 'ok' ? result.value : 'failed';
}

const status = (state: 'success' | 'pending' | 'failure'): ResultEffect => ({
  kind: 'verdict-status',
  state,
  description: `APPROVED round 1 by m`,
});

function pickComment(id: number, body: string, author = LOGIN): TrackerComment {
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author,
    createdAt: '2026-12-18T10:00:00Z',
    updatedAt: '2026-12-18T10:00:00Z',
    body,
  };
}

const cycleOp: Op<'cycle'> = async () => Promise.resolve(ok('cycle' as const));

const PICK: ResultEffect = { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: 'b.md' };

describe('read-backs: unit tests generated from this BDD description: Given a write whose answer was lost, When the effect reads the tracker back, Then a verdict status is found by its state on the head, an own pick comment is found by its run even when the body was changed, and a dependency write tells added, exists or cycle', () => {
  it('[ADBK-01] a verdict status of the same state on the same head is found (valid)', async () => {
    const job = jobOf(
      { state: 'code-review', pulls: [pullOf([{ name: 'review/verdict', status: 'success' }])] },
      status('success'),
    );
    expect(await back(job)).toStrictEqual({ pull: 7 });
  });

  it('[ADBK-02] a verdict status of another state, on another head, or absent is not found (invalid)', async () => {
    const other = jobOf(
      { state: 'code-review', pulls: [pullOf([{ name: 'review/verdict', status: 'pending' }])] },
      status('success'),
    );
    expect(await back(other)).toBeUndefined();
    const moved = jobOf(
      {
        state: 'code-review',
        pulls: [pullOf([{ name: 'review/verdict', status: 'success' }], SAMPLE_SHA)],
      },
      status('success'),
    );
    expect(await back(moved)).toBeUndefined();
    const absent = jobOf({ state: 'code-review', pulls: [pullOf([])] }, status('success'));
    expect(await back(absent)).toBeUndefined();
  });

  it('[ADBK-03] a verdict status with no pull of the run is not found and reads nothing (exceptional)', async () => {
    const job = jobOf({ state: 'code-review', pulls: [pullOf([])] }, status('success'), {
      pull: undefined,
    });
    expect(await back(job)).toBeUndefined();
  });

  it('[ADBK-04] an own pick comment of this run is found although the stored body differs from the written one (valid)', async () => {
    const job = jobOf(
      { state: 'decide', labels: ['stage:decide'], comments: [pickComment(950, `${PICK_BODY}\n`)] },
      PICK,
      { body: `${PICK_BODY}  ` },
    );
    expect(await back(job)).toMatchObject({ comment: 950 });
  });

  it('[ADBK-05] a pick comment of another run, of another author or older than the claim is not found (invalid)', async () => {
    const otherRun = jobOf(
      {
        state: 'decide',
        labels: ['stage:decide'],
        comments: [pickComment(950, PICK_BODY.replace(SAMPLE_RUN, 'x/y/z@1'))],
      },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(otherRun)).toBeUndefined();
    const stranger = jobOf(
      {
        state: 'decide',
        labels: ['stage:decide'],
        comments: [pickComment(950, PICK_BODY, 'mallory')],
      },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(stranger)).toBeUndefined();
    const old = jobOf(
      { state: 'decide', labels: ['stage:decide'], comments: [pickComment(100, PICK_BODY)] },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(old)).toBeUndefined();
  });

  it('[ADBK-06] an add-dependency effect of a circular dependency fails with invalid-transition and is not retried as a write (invalid)', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'] });
    const cyclic = {
      ...bench.deps,
      tracker: { ...bench.deps.tracker, addDependency: () => cycleOp },
    };
    const job: WriteJob = {
      d: cyclic,
      i: bench.input,
      index: 0,
      effect: { kind: 'add-dependency', blocker: 4000 },
      body: '',
      refs: { issues: new Map(), urls: new Map() },
      pull: undefined,
      prHead: undefined,
    };
    const result = await run(writeEffect(job));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toContain('circular');
  });

  it('[ADBK-07] a Depends on line that would make a cycle is not repaired and the claim check says unknown (exceptional)', async () => {
    const r = rig({
      issues: [sampleIssue({ number: 9, labels: ['stage:red'] })],
    });
    const cyclic = {
      ...r.ports,
      tracker: {
        ...r.ports.tracker,
        addDependency: () => cycleOp,
      },
    };
    const answer = await run(repairDependencyGap(cyclic, 7, 'Depends on #9', []));
    expect(answer).toStrictEqual({ kind: 'ok', value: 'unknown' });
  });
});
