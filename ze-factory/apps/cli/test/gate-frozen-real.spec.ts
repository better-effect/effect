import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { frozenPaths } from '@better-effect/zf-gates';
import type { GateStep } from '@better-effect/zf-gates';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { DEFAULT_FROZEN_PATHS } from '@better-effect/zf-model';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const SPEC = 'tools/test/x.spec.ts';
const CASE_MS = 180_000;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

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

async function frozen(w: World): Promise<GateStep> {
  const git = gitPort({ mainClone: w.main, exec: execOf(ENVIRONMENT) });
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

describe('the frozen-paths gate on a real repository: unit tests generated from this BDD description: Given a temporary repository with a RED commit on the issue branch and a GREEN branch, When GREEN merges main and the gate reads the merge commit through the real git port, Then a clean merge of main passes (GFR-01), a conflict in the spec that was resolved by hand passes (GFR-02), a hand edit of a spec inside a merge is a follow-up (GFR-03), and an own commit that edits a spec is a follow-up (GFR-04)', () => {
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
      expect(() => sh(w.main, 'merge', '--no-ff', '-q', '-m', 'merge main', 'main')).toThrow(
        'Command failed: git merge --no-ff -q -m merge main main',
      );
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
});
