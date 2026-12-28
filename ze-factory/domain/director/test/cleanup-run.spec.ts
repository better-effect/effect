import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit, fakeLog, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { RunStanding } from '@better-effect/zf-worktrees';
import { cleanupRun, DRY_RUN_REASON } from '../src/cleanup-run.ts';
import { pruneAtStart } from '../src/wiring-leftovers.ts';
import type { CleanupRunInput } from '../src/cleanup-run.ts';
import { done } from './support/quiet-steps.ts';

const MAIN = '/main';
const ROOT = `${MAIN}/.worktrees`;
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const LIVE_RUN = 'octo/mbp/mbp-worker-2@20261222T100000Z';
const INSTANCE = 'inst-a';
const HEAD = 'a'.repeat(40);
const CLEAN = `${ROOT}/red-12`;
const DIRTY = `${ROOT}/red-13`;
const FOREIGN = `${ROOT}/red-14`;
const LIVE = `${ROOT}/red-15`;
const SCRATCH = `${ROOT}/scratch/octo-mbp-mbp-worker-1@20261221T100000Z/plan-5-scratch`;
const HOUR = 3_600_000;

function standing(value: RunStanding) {
  return (): Op<RunStanding> => op('standing')(async () => Promise.resolve(value));
}

function worldOf(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  const paths = [CLEAN, DIRTY, FOREIGN, LIVE, SCRATCH];
  return fakeGit({
    worktrees: [
      { path: MAIN, head: HEAD, branch: 'main' },
      ...paths.map((path) => ({
        path,
        head: HEAD,
        branch: path === SCRATCH ? undefined : 'issue-1',
      })),
      { path: `${ROOT}/docs`, head: HEAD, branch: 'docs' },
    ],
    marks: Object.fromEntries(
      paths
        .filter((path) => path !== FOREIGN)
        .map((path) => [path, path === LIVE ? LIVE_RUN : RUN]),
    ),
    instances: Object.fromEntries(paths.map((path) => [path, INSTANCE])),
    statuses: { [DIRTY]: ['?? work.txt'], [SCRATCH]: ['?? m.txt'] },
    ranges: Object.fromEntries(paths.map((path) => [`${path} origin/main..HEAD`, 0])),
    ...patch,
  });
}

function inputOf(git: ReturnType<typeof fakeGit>, apply: boolean): CleanupRunInput {
  return {
    apply,
    base: {
      git,
      lock: serialLock(),
      log: fakeLog(),
      state: sampleState({ slots: [] }),
      instance: INSTANCE,
      standing: (runID: string) => (runID === LIVE_RUN ? standing('live')() : standing('ended')()),
      root: ROOT,
      legacyRoot: `${MAIN}/.git/scratch`,
      sinkOf: () => ({
        fileOf: () => done(undefined),
        seal: () => done(false),
        discard: () => done(undefined),
      }),
    },
    recent: {
      roots: [ROOT],
      scratchMarks: ['/scratch/'],
      scratchKeepDays: 7,
      modifiedAt: () => done<number | undefined>(0),
      now: 100 * 24 * HOUR,
    },
  };
}

function removals(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

describe('cleanup run by hand: unit tests generated from this BDD description: Given the worktrees of the director and a person who runs the cleanup alone, When it runs without --apply and with --apply, Then the dry run names every worktree with its outcome and the reason, removes nothing and writes no patch, the run with --apply removes only what the pass would remove (owned, ended, clean, head on a remote ref, plain remove), a dirty, foreign or live worktree is kept with its reason in both runs, and a git error while it lists the worktrees fails the run and changes nothing (ADCU-01 to ADCU-05)', () => {
  it('[ADCU-01] the dry run says it would remove the clean owned worktree and calls no remove (valid)', async () => {
    const git = worldOf();
    const result = await run(cleanupRun(inputOf(git, false)));
    expect(result.kind).toBe('ok');
    const notes = result.kind === 'ok' ? result.value : [];
    expect(notes.find((note) => note.path === CLEAN)?.outcome).toBe('removed');
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCU-02] the run with --apply removes the clean owned worktree with a plain remove and nothing else (valid)', async () => {
    const git = worldOf();
    await run(cleanupRun(inputOf(git, true)));
    expect(removals(git)).toStrictEqual([[CLEAN, false]]);
  });

  it('[ADCU-03] a dirty worktree and a worktree with no mark are kept with their reasons, in the dry run and in the run with --apply (invalid)', async () => {
    for (const apply of [false, true]) {
      const git = worldOf();
      const result = await run(cleanupRun(inputOf(git, apply)));
      const notes = result.kind === 'ok' ? result.value : [];
      expect(notes.find((note) => note.path === DIRTY)?.outcome).toBe('kept-dirty');
      expect(notes.find((note) => note.path === FOREIGN)).toMatchObject({
        outcome: 'kept-not-owned',
        why: 'it has no run mark',
      });
      expect(notes.find((note) => note.path === LIVE)?.outcome).toBe('kept-in-use');
      expect(removals(git).flat()).not.toContain(DIRTY);
      expect(removals(git).flat()).not.toContain(FOREIGN);
    }
  });

  it('[ADCU-04] a scratch worktree with changes is not saved and not removed in the dry run, and the reason says that --apply does it (invalid)', async () => {
    const git = worldOf();
    const result = await run(cleanupRun(inputOf(git, false)));
    const notes = result.kind === 'ok' ? result.value : [];
    expect(notes.find((note) => note.path === SCRATCH)?.why).toContain(DRY_RUN_REASON);
    expect(git.calls.map((call) => call.method)).not.toContain('writePatch');
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCU-05] a git error while it lists the worktrees fails the run and removes nothing (exceptional)', async () => {
    const git = worldOf();
    git.failNext('worktrees', 'fatal: no list');
    const result = await run(cleanupRun(inputOf(git, true)));
    expect(result.kind).toBe('failure');
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCU-06] the worktree of a run that holds a slot is never removed by a cleanup that runs beside the claim, with no wait for the cleanup (invalid)', async () => {
    const git = worldOf();
    const worktree = {
      path: CLEAN,
      name: 'red-12',
      branch: 'issue-12',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const state = sampleState({
      slots: [sampleSlot({ run: sampleRun({ runId: RUN, worktree }) })],
    });
    const base = { ...inputOf(git, true).base, state };
    const counts = await run(pruneAtStart(base));
    expect(counts.kind === 'ok' ? counts.value.worktrees : undefined).toBe(0);
    expect(removals(git).flat()).not.toContain(CLEAN);
  });
});
