import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ReviewThread, TrackerError, WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { collectInputs } from '../src/inputs-collect.ts';
import type { InputFile } from '../src/inputs.ts';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  samplePull,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import {
  itemOf,
  markersFor,
  MARKER_TEXTS,
  pullOf,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';

const THREAD: ReviewThread = {
  id: 'PRRT_open',
  isResolved: false,
  path: 'src/a.ts',
  first: { author: 'bot', body: 'rename it', createdAt: '2026-12-18T10:00:00Z' },
  recent: [{ author: 'bot', body: 'rename it', createdAt: '2026-12-18T10:00:00Z' }],
};

function seededTracker() {
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 })],
      pulls: [samplePull(41)],
      reviewThreads: { 41: [THREAD] },
      bodyEdits: { 12: [{ editedAt: '2026-12-01T10:00:00Z', text: 'first body' }] },
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

interface Probe {
  active: number;
  most: number;
}

function slowTracker(probe: Probe) {
  const tracker = seededTracker();
  const slow = <A>(read: () => Op<A, TrackerError>): Op<A, TrackerError> =>
    op<{ errors: TrackerError }>('slow-read')(async (ctx) => {
      probe.active += 1;
      probe.most = Math.max(probe.most, probe.active);
      await ctx.sleep(5);
      const result = await ctx.use(read());
      probe.active -= 1;
      return result;
    });
  return {
    ...tracker,
    reviewThreads: (pr: number) => slow(() => tracker.reviewThreads(pr)),
    bodyHistory: (n: number) => slow(() => tracker.bodyHistory(n)),
  };
}

async function filesOf(
  state: WorkState,
  tracker: ReturnType<typeof slowTracker> | ReturnType<typeof seededTracker>,
  git: GitPort = fakeGit(),
): Promise<readonly InputFile[]> {
  const snapshot = itemOf({ labels: [`stage:${state}`], pull: pullOf() });
  return valueOf(
    await run(
      collectInputs(tracker, git, {
        state,
        snapshot,
        queue: undefined,
        markers: markersFor(snapshot),
        rows: [],
        markerTexts: MARKER_TEXTS,
        mainClone: '/main',
        branch: 'issue-12',
        questionQueue: 730,
      }),
    ),
  );
}

function jsonOf(files: readonly InputFile[], name: string): Map<string, unknown> {
  const parsed: unknown = JSON.parse(files.find((f) => f.name === name)?.text ?? '{}');
  return parsed !== null && typeof parsed === 'object'
    ? new Map<string, unknown>(Object.entries(parsed))
    : new Map<string, unknown>();
}

describe('parallel input reads: unit tests generated from this BDD description: Given a work order whose inputs come from several independent tracker and git reads, When the input files are collected, Then the reads run at the same time, a failed read puts its error into its own file and the others still arrive, the decide state reads no diff, and the files are the same as when the reads ran one after another', () => {
  it('[ADIP-01] the thread read and the body history read are in flight at the same time (valid)', async () => {
    const probe: Probe = { active: 0, most: 0 };
    await filesOf('code-review', slowTracker(probe));
    expect(probe.most).toBe(2);
  });

  it('[ADIP-02] a failed thread read does not stop the body history and the other inputs (invalid)', async () => {
    const tracker = seededTracker();
    tracker.failNext('reviewThreads', 'outage');
    const files = await filesOf('code-review', tracker);
    const threads = jsonOf(files, 'pr-threads.json');
    const history = jsonOf(files, 'body-history.json');
    expect(threads.get('error')).not.toBeNull();
    expect(history.get('error')).toBeNull();
    expect(history.get('edits')).toStrictEqual([
      { editedAt: '2026-12-01T10:00:00Z', text: 'first body' },
    ]);
  });

  it('[ADIP-03] the decide state reads no diff and no threads (exceptional)', async () => {
    const git = fakeGit();
    let reads = 0;
    const counting: GitPort = {
      ...git,
      remoteHead: (branch) => {
        reads += 1;
        return git.remoteHead(branch);
      },
    };
    const files = await filesOf('decide', seededTracker(), counting);
    expect(reads).toBe(0);
    expect(files.find((f) => f.name === 'pr-threads.json')).toBeUndefined();
  });

  it('[ADIP-04] the files are the same names in the same order as the reads in a row would give (valid)', async () => {
    const parallel = await filesOf('code-review', slowTracker({ active: 0, most: 0 }));
    const plain = await filesOf('code-review', seededTracker());
    expect(parallel.map((f) => f.name)).toStrictEqual(plain.map((f) => f.name));
    expect(parallel.map((f) => f.text)).toStrictEqual(plain.map((f) => f.text));
  });
});
