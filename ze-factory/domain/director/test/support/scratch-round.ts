import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { fakeGit, fakeLog, SAMPLE_SHA, sampleState } from '@better-effect/zf-testkit';
import { isTidyCandidate } from '@better-effect/zf-worktrees';
import type { RunStanding } from '@better-effect/zf-worktrees';
import {
  CLEANUP_PASS_LIMIT,
  newCleanupMemory,
  worktreeCleanupOf,
} from '../../src/worktree-cleanup.ts';
import { tidyPass } from '../../src/worktree-tidy.ts';
import { done } from './quiet-steps.ts';

const MINUTE_MS = 60_000;
const ROOT = '/main/.worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const INSTANCE = 'inst-a';
const NOW = 100 * 24 * 60 * MINUTE_MS;
export const SCRATCH_TREE = `${ROOT}/scratch/octo-mbp-mbp-worker-1@20261221T100000Z/red-20-scratch`;

function ended(): Op<RunStanding> {
  return op('standing-ended')(async () => Promise.resolve<RunStanding>('ended'));
}

export async function scratchRound(input: {
  readonly candidates: number;
  readonly endedMinutesAgo: number;
}): Promise<readonly unknown[]> {
  const kept = Array.from(
    { length: input.candidates - 1 },
    (_, at) => `${ROOT}/red-${String(1000 + at)}`,
  );
  const paths = [...kept, SCRATCH_TREE];
  const entries: readonly WorktreeEntry[] = paths.map((path) => ({
    path,
    head: SAMPLE_SHA,
    branch: undefined,
  }));
  const git = fakeGit({
    worktrees: entries,
    marks: Object.fromEntries(paths.map((path) => [path, RUN])),
    instances: Object.fromEntries(paths.map((path) => [path, INSTANCE])),
    statuses: Object.fromEntries(kept.map((path) => [path, ['?? work.txt']])),
    ranges: Object.fromEntries(paths.map((path) => [`${path} origin/main..HEAD`, 0])),
  });
  const log = fakeLog();
  const shape = { root: ROOT, legacyRoot: '/main/.git/scratch' };
  const base = {
    ...shape,
    git,
    log,
    lock: serialLock(),
    state: sampleState({ slots: [] }),
    instance: INSTANCE,
    standing: ended,
    lockLight: true,
    sinkOf: () => ({
      fileOf: () => done(undefined),
      seal: () => done(false),
      discard: () => done(undefined),
    }),
  };
  const step = worktreeCleanupOf(
    {
      log,
      entries: () => git.worktrees(),
      isCandidate: (entry) => isTidyCandidate(shape, entry),
      tidy: ({ entries: taken, skip, note, now }) =>
        tidyPass(
          { ...base, note },
          {
            entries: taken,
            skip,
            recent: {
              roots: [ROOT],
              scratchMarks: ['/scratch/'],
              scratchKeepDays: 7,
              modifiedAt: () => done<number | undefined>(NOW - input.endedMinutesAgo * MINUTE_MS),
              now,
            },
          },
        ),
      writeList: () => done(undefined),
      listFile: '/home/kept-worktrees.txt',
      admins: () => done(new Map<string, string>()),
      foreign: () => done<string | undefined>(undefined),
      fingerprint: () => done<string | undefined>(undefined),
      live: () => new Set<string>(),
    },
    newCleanupMemory(),
  );
  for (let pass = 0; pass < Math.ceil(input.candidates / CLEANUP_PASS_LIMIT); pass += 1) {
    await run(step({ now: NOW + pass, limit: CLEANUP_PASS_LIMIT }));
  }
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}
