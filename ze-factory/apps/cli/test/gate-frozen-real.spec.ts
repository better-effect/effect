import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { frozenPaths } from '@better-effect/zf-gates';
import type { GateStep } from '@better-effect/zf-gates';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { DEFAULT_FROZEN_PATHS, ExecError, isHostFault } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { GIT_ENVIRONMENT, sh } from './support/git-fixture.ts';

const SPEC = 'tools/test/x.spec.ts';
const CASE_MS = 180_000;

function put(cwd: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
}

function commitFile(cwd: string, file: string, text: string): string {
  put(cwd, file, text);
  sh(cwd, 'add', file);
  sh(cwd, 'commit', '-q', '-m', file);
  return sh(cwd, 'rev-parse', 'HEAD');
}

const LINES = Array.from({ length: 12 }, (_, at) => `line ${String(at + 1)}\n`);

function withLine(at: number, text: string): string {
  return LINES.map((line, index) => (index === at ? `${text}\n` : line)).join('');
}

interface World {
  readonly main: string;
  readonly red: string;
}

function world(root: string): World {
  const main = path.join(root, 'main');
  sh(root, 'init', '-q', '-b', 'main', main);
  commitFile(main, SPEC, LINES.join(''));
  commitFile(main, 'src/a.ts', 'a\n');
  sh(main, 'update-ref', 'refs/remotes/origin/main', 'main');
  sh(main, 'checkout', '-q', '-b', 'issue-1');
  const red = commitFile(main, SPEC, withLine(0, 'red line 1'));
  return { main, red };
}

function mainMoves(w: World, file: string, text: string): void {
  sh(w.main, 'checkout', '-q', 'main');
  commitFile(w.main, file, text);
  sh(w.main, 'update-ref', 'refs/remotes/origin/main', 'main');
  sh(w.main, 'checkout', '-q', 'issue-1');
}

const SCRATCH = 'tools/test/zz-scratch.spec.ts';

function scratchAddedAndRemoved(w: World): void {
  commitFile(w.main, SCRATCH, 'scratch\n');
  sh(w.main, 'rm', '-q', SCRATCH);
  sh(w.main, 'commit', '-q', '-m', 'remove the scratch spec');
}

const LATE = 'git: no end after 60000 ms';

function lateOn(word: string): Exec {
  const real = execOf(GIT_ENVIRONMENT);
  const error = new ExecError({ message: LATE, command: ['git'], reason: 'timeout' });
  const late = op<{ errors: ExecError }>('git-late')(async (ctx) =>
    Promise.resolve(ctx.fail(error)),
  );
  let merged = false;
  return (input) => {
    if (input.args.includes('merge-tree')) merged = true;
    const hit = input.args.includes(word) && (word !== 'diff' || merged);
    return hit ? late : real(input);
  };
}

async function frozen(w: World, exec: Exec = execOf(GIT_ENVIRONMENT)): Promise<GateStep> {
  const git = gitPort({ mainClone: w.main, exec });
  const site = {
    d: { git },
    i: {
      frozenSha: w.red,
      worktree: w.main,
      mainClone: w.main,
      commands: { frozenPaths: DEFAULT_FROZEN_PATHS },
    },
  };
  const result = await run(frozenPaths(site));
  return result.kind === 'ok' ? result.value : { kind: 'failed', cause: result.kind };
}

describe('the frozen-paths gate on a real repository: unit tests generated from this BDD description: Given a temporary repository with a RED commit on the issue branch and a GREEN branch, When GREEN merges main and the gate reads the merge commit through the real git port, Then a clean merge of main passes (GFR-01), a conflict in the spec that was resolved by hand passes (GFR-02), a hand edit of a spec inside a merge is a follow-up (GFR-03), an own commit that edits a spec is a follow-up (GFR-04), a spec that own commits added and removed passes (GFR-05), and a compare with no common commit or with a git call past its time limit is a runner fault with the reason (GFR-06, GFR-07)', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-frozen-real-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[GFR-01] a clean merge of main that changed another line of the frozen spec passes (valid)',
    async () => {
      const w = world(root);
      commitFile(w.main, 'src/b.ts', 'b\n');
      mainMoves(w, SPEC, withLine(10, 'main line 11'));
      sh(w.main, 'merge', '--no-ff', '-q', '-m', 'merge main', 'main');
      expect(await frozen(w)).toStrictEqual({ kind: 'ok' });
    },
    CASE_MS,
  );

  it(
    '[GFR-02] a conflict in the frozen spec that the model resolved by hand passes (valid)',
    async () => {
      const w = world(root);
      mainMoves(w, SPEC, withLine(0, 'main line 1'));
      expect(() => sh(w.main, 'merge', '--no-ff', '-q', '-m', 'merge main', 'main')).toThrow();
      put(w.main, SPEC, withLine(0, 'resolved line 1'));
      sh(w.main, 'add', SPEC);
      sh(w.main, 'commit', '-q', '-m', 'merge main');
      expect(await frozen(w)).toStrictEqual({ kind: 'ok' });
    },
    CASE_MS,
  );

  it(
    '[GFR-03] a merge of main that the model edited by hand in the spec outside any conflict is a follow-up (invalid)',
    async () => {
      const w = world(root);
      mainMoves(w, 'src/b.ts', 'b\n');
      sh(w.main, 'merge', '--no-ff', '--no-commit', '-q', 'main');
      put(w.main, SPEC, withLine(5, 'hand line 6'));
      sh(w.main, 'add', SPEC);
      sh(w.main, 'commit', '-q', '-m', 'merge main');
      const step = await frozen(w);
      expect(step.kind).toBe('follow-up');
      expect(step.kind === 'follow-up' ? step.findings[0]?.what : '').toContain(SPEC);
    },
    CASE_MS,
  );

  it(
    '[GFR-04] an own commit that edits the frozen spec is a follow-up that names the spec (invalid)',
    async () => {
      const w = world(root);
      commitFile(w.main, SPEC, withLine(3, 'own line 4'));
      const step = await frozen(w);
      expect(step.kind).toBe('follow-up');
      expect(step.kind === 'follow-up' ? step.findings[0]?.what : '').toContain(SPEC);
    },
    CASE_MS,
  );

  it(
    '[GFR-05] [regression] a spec that one own commit added and a later one removed passes, with main merged after it (valid)',
    async () => {
      const w = world(root);
      scratchAddedAndRemoved(w);
      mainMoves(w, 'src/b.ts', 'b\n');
      sh(w.main, 'merge', '--no-ff', '-q', '-m', 'merge main', 'main');
      expect(await frozen(w)).toStrictEqual({ kind: 'ok' });
    },
    CASE_MS,
  );

  it(
    '[GFR-06] a removed spec that cannot be compared, because main shares no commit with the branch, is a runner fault that says so (exceptional)',
    async () => {
      const w = world(root);
      scratchAddedAndRemoved(w);
      const tree = sh(w.main, 'rev-parse', 'HEAD^{tree}');
      const foreign = sh(w.main, 'commit-tree', tree, '-m', 'foreign');
      sh(w.main, 'update-ref', 'refs/remotes/origin/main', foreign);
      expect(await frozen(w)).toStrictEqual({
        kind: 'failed',
        cause: `gate-tool-fault: frozen-paths: cannot compare ${SCRATCH} with the RED commit plus main: the branch and origin/main have no common commit`,
      });
    },
    CASE_MS,
  );

  it(
    '[GFR-07] a compare whose merge base, merge check or diff runs past the time limit is a runner fault that keeps the reason, so the runner sees a host fault (exceptional)',
    async () => {
      const w = world(root);
      scratchAddedAndRemoved(w);
      const cause = `gate-tool-fault: frozen-paths: cannot compare ${SCRATCH} with the RED commit plus main: timed out: ${LATE}`;
      for (const word of ['merge-base', 'merge-tree', 'diff']) {
        expect(await frozen(w, lateOn(word))).toStrictEqual({ kind: 'failed', cause });
      }
      expect(isHostFault(cause)).toBe(true);
    },
    CASE_MS,
  );
});
