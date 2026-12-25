import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { cleanupRun } from '@better-effect/zf-director';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { serialLock } from '@better-effect/zf-model';
import { fakeLog, sampleState } from '@better-effect/zf-testkit';
import type { BranchPull, RunStanding, TidyNote } from '@better-effect/zf-worktrees';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const CASE_MS = 180_000;
const RUN = 'octo/mbp/w-1@20261218T090000Z';
const BEFORE = '2026-12-18T10:00:00Z';
const MERGED_AT = '2026-12-19T10:00:00Z';
const AFTER = '2026-12-20T10:00:00Z';
const BASE = 'one\ntwo\nthree\n';
const MERGED: BranchPull = { kind: 'merged', number: 7, mergedAt: MERGED_AT };

function shAt(at: string, cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...ENVIRONMENT, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commitAt(at: string, cwd: string, file: string, text: string): void {
  writeFileSync(path.join(cwd, file), text);
  shAt(at, cwd, 'add', file);
  shAt(at, cwd, 'commit', '-q', '-m', file);
}

function valueOp<A>(value: A): Op<A> {
  return op('value')(async () => Promise.resolve(value));
}

function markIn(tree: string): void {
  const file = shAt(BEFORE, tree, 'rev-parse', '--path-format=absolute', '--git-path', 'run-id');
  writeFileSync(file, `${RUN}\ninst-a\n`);
}

interface Squashed {
  readonly main: string;
  readonly origin: string;
  readonly tree: string;
}

function squashed(root: string, landed?: string): Squashed {
  const main = path.join(root, 'main');
  const origin = path.join(root, 'origin.git');
  const trees = path.join(root, 'trees');
  const tree = path.join(trees, 'red-1');
  mkdirSync(trees);
  shAt(BEFORE, root, 'init', '-q', '--bare', '-b', 'main', origin);
  shAt(BEFORE, root, 'init', '-q', '-b', 'main', main);
  commitAt(BEFORE, main, 'a.ts', BASE);
  shAt(BEFORE, main, 'remote', 'add', 'origin', origin);
  shAt(BEFORE, main, 'worktree', 'add', '-q', '-b', 'issue-1', tree);
  commitAt(BEFORE, tree, 'a.ts', BASE.replace('one', 'ONE'));
  commitAt(BEFORE, tree, 'own.ts', 'first\n');
  commitAt(BEFORE, tree, 'own.ts', 'second\n');
  shAt(BEFORE, tree, 'push', '-q', 'origin', 'main', 'issue-1');
  commitAt(BEFORE, main, 'other.ts', 'other\n');
  shAt(MERGED_AT, main, 'merge', '-q', '--squash', 'issue-1');
  if (landed !== undefined) writeFileSync(path.join(main, 'own.ts'), landed);
  shAt(MERGED_AT, main, 'commit', '-q', '-a', '-m', 'squash (#7)');
  commitAt(AFTER, main, 'later.ts', 'later\n');
  shAt(AFTER, main, 'push', '-q', 'origin', 'main', ':issue-1');
  shAt(AFTER, main, 'fetch', '-q', '--prune', 'origin');
  markIn(tree);
  return { main, origin, tree };
}

function scratchAt(w: Squashed, name: string): string {
  const tree = path.join(path.dirname(w.tree), 'scratch', 'octo-run', name);
  shAt(BEFORE, w.main, 'worktree', 'add', '-q', '--detach', tree, 'issue-1');
  markIn(tree);
  return tree;
}

async function cleaned(
  w: Squashed,
  input: { readonly pull?: BranchPull | 'off'; readonly apply?: boolean } = {},
): Promise<readonly TidyNote[]> {
  const pull = input.pull ?? MERGED;
  const root = path.dirname(w.tree);
  const result = await run(
    cleanupRun({
      apply: input.apply ?? true,
      base: {
        git: gitPort({
          mainClone: w.main,
          exec: execOf(ENVIRONMENT),
          network: { kind: 'url', url: w.origin },
          lsof: ['true'],
        }),
        lock: serialLock(),
        log: fakeLog(),
        state: sampleState({ slots: [] }),
        instance: 'inst-a',
        standing: () => valueOp<RunStanding>('ended'),
        root,
        legacyRoot: path.join(w.main, '.git', 'scratch'),
        sinkOf: () => ({
          fileOf: () => valueOp(undefined),
          seal: () => valueOp(false),
          discard: () => valueOp(undefined),
        }),
        ...(pull === 'off' ? {} : { merged: { pullOf: () => valueOp(pull) } }),
      },
      recent: {
        roots: [root],
        scratchMarks: ['/scratch/'],
        scratchKeepDays: 7,
        modifiedAt: () => valueOp<number | undefined>(0),
        now: Date.parse(AFTER),
      },
    }),
  );
  return result.kind === 'ok' ? result.value : panic(new Error(`ended as ${result.kind}`));
}

function noteOf(notes: readonly TidyNote[], tree: string): TidyNote | undefined {
  return notes.find((note) => note.path === tree);
}

describe('cleanup of merged work with real git: unit tests generated from this BDD description: Given a worktree with three commits whose branch was squashed into main and deleted on the remote, When the cleanup judges it, Then it goes with the proof in the note, and a dry run only says so (MCR-01), with no pull request the content alone decides (MCR-02); it stays with an extra commit after the merge, also when that commit only takes merged work back (MCR-03), when main holds other content although the pull request is merged (MCR-04), when the pull request is closed, open or unread (MCR-05), when it holds a change that is not committed (MCR-06) and when the rule is off (MCR-07); a scratch worktree follows the same proof, so a merge that was committed with conflict marks stays (MCR-08)', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'merged-cleanup-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[MCR-01] the squashed worktree goes with the proof in the note, its local branch stays, and a dry run removes nothing (valid)',
    async () => {
      const w = squashed(root);
      const proof = {
        outcome: 'removed',
        merged: true,
        why: 'its whole change is in origin/main: a merge of its head changes no file of main, and pull request #7 is merged',
      };
      expect(noteOf(await cleaned(w, { apply: false }), w.tree)).toMatchObject(proof);
      expect(existsSync(w.tree)).toBe(true);
      expect(noteOf(await cleaned(w), w.tree)).toMatchObject(proof);
      expect(existsSync(w.tree)).toBe(false);
      expect(shAt(AFTER, w.main, 'rev-parse', '--verify', 'refs/heads/issue-1')).not.toBe('');
    },
    CASE_MS,
  );

  it(
    '[MCR-02] a branch with no pull request goes on the content alone (valid)',
    async () => {
      const w = squashed(root);
      const note = noteOf(await cleaned(w, { pull: { kind: 'none' } }), w.tree);
      expect(note?.why).toContain('its branch has no pull request');
      expect(existsSync(w.tree)).toBe(false);
    },
    CASE_MS,
  );

  it.each([
    ['adds a line', 'own.ts', 'second\nthird\n'],
    ['takes merged work back', 'a.ts', BASE],
  ])(
    '[MCR-03] one commit after the merge that %s keeps the worktree (invalid)',
    async (_, file, text) => {
      const w = squashed(root);
      commitAt(AFTER, w.tree, file, text);
      expect(noteOf(await cleaned(w), w.tree)?.outcome).toBe('kept-unpushed');
      expect(existsSync(w.tree)).toBe(true);
    },
    CASE_MS,
  );

  it(
    '[MCR-04] a merged pull request whose content on main differs keeps the worktree (invalid)',
    async () => {
      const w = squashed(root, 'changed in review\n');
      expect(noteOf(await cleaned(w), w.tree)?.outcome).toBe('kept-unpushed');
      expect(existsSync(w.tree)).toBe(true);
    },
    CASE_MS,
  );

  it.each(['not-merged', 'unread'] as const)(
    '[MCR-05] a pull request that is %s keeps the worktree although the content is on main (invalid, exceptional)',
    async (kind) => {
      const w = squashed(root);
      expect(noteOf(await cleaned(w, { pull: { kind } }), w.tree)?.outcome).toBe('kept-unpushed');
      expect(existsSync(w.tree)).toBe(true);
    },
    CASE_MS,
  );

  it.each([
    ['a new file', 'new.ts'],
    ['a changed file', 'a.ts'],
  ])(
    '[MCR-06] a merged worktree with %s stays (invalid)',
    async (_, file) => {
      const w = squashed(root);
      writeFileSync(path.join(w.tree, file), 'mine\n');
      expect(noteOf(await cleaned(w), w.tree)?.outcome).toMatch(/^kept-/u);
      expect(existsSync(path.join(w.tree, file))).toBe(true);
    },
    CASE_MS,
  );

  it(
    '[MCR-07] with the rule off the merged worktree stays as unpushed (invalid)',
    async () => {
      const w = squashed(root);
      expect(noteOf(await cleaned(w, { pull: 'off' }), w.tree)?.outcome).toBe('kept-unpushed');
      expect(existsSync(w.tree)).toBe(true);
    },
    CASE_MS,
  );

  it(
    '[MCR-08] a scratch worktree with the merged work goes, and one whose merge was committed with conflict marks stays (valid, exceptional)',
    async () => {
      const w = squashed(root);
      const clean = scratchAt(w, 'red-1-scratch');
      const marks = scratchAt(w, 'red-1-scratch-2');
      commitAt(BEFORE, marks, 'own.ts', '<<<<<<< HEAD\nsecond\n=======\nfirst\n>>>>>>> main\n');
      const notes = await cleaned(w);
      expect(noteOf(notes, clean)).toMatchObject({ outcome: 'removed', merged: true });
      expect(existsSync(clean)).toBe(false);
      expect(noteOf(notes, marks)?.outcome).toBe('kept-unpushed');
      expect(existsSync(marks)).toBe(true);
    },
    CASE_MS,
  );
});
