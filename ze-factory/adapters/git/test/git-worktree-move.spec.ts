import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  markersOf,
  realExec,
  repo,
  script,
  sh,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

interface World {
  readonly main: string;
  readonly wt: string;
  readonly to: string;
  readonly git: GitPort;
}

function build(lab: Lab): World {
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  commit(lab, main, '.gitignore', 'ignored.log\n', 'ignore');
  const wt = path.join(lab.root, 'scratch', 'slot-a', 'room');
  mkdirSync(path.dirname(wt), { recursive: true });
  sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  const to = path.join(lab.root, 'scratch', 'run-1', 'left-room-plan-12-scratch');
  mkdirSync(path.dirname(to), { recursive: true });
  const git = gitPort({ mainClone: main, exec: realExec(lab.env, []), env: lab.env });
  return { main, wt, to, git };
}

function failure(result: { readonly kind: string; readonly error?: { readonly message: string } }) {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('move of a worktree with real git: unit tests generated from this BDD description: Given a main clone and a detached linked worktree that holds a staged file, an untracked file, an ignored file and a changed tracked file, When the runner moves the worktree to a free path, Then every file is at the new path with its content and its stage, the old path is gone, the main clone lists only the new path and its admin files follow it, a move to a taken path or from a relative path fails and changes nothing, a worktree config with a filter is refused before git runs it, and a move into a run folder that does not exist yet makes that folder first (ZGW-01 to ZGW-04)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGW-01] a dirty worktree moves with every file, its stage and its admin mark, and the main clone lists the new path (valid)',
    async () => {
      const world = build(lab);
      writeFileSync(path.join(world.wt, 'probe.spec.ts'), 'probe\n');
      sh(lab, world.wt, 'add', 'probe.spec.ts');
      writeFileSync(path.join(world.wt, 'untracked.txt'), 'u\n');
      writeFileSync(path.join(world.wt, 'ignored.log'), 'i\n');
      writeFileSync(path.join(world.wt, 'f.txt'), 'two\n');
      const admin = sh(lab, world.wt, 'rev-parse', '--absolute-git-dir').trim();
      writeFileSync(path.join(admin, 'run-id'), 'run-1\n');
      const result = await run(world.git.moveWorktree(world.wt, world.to));
      expect(result.kind).toBe('ok');
      expect(existsSync(world.wt)).toBe(false);
      for (const [name, text] of [
        ['probe.spec.ts', 'probe\n'],
        ['untracked.txt', 'u\n'],
        ['ignored.log', 'i\n'],
        ['f.txt', 'two\n'],
      ] as const) {
        expect(readFileSync(path.join(world.to, name), 'utf8')).toBe(text);
      }
      expect(sh(lab, world.to, 'status', '--short')).toContain('A  probe.spec.ts');
      const listed = sh(lab, world.main, 'worktree', 'list', '--porcelain');
      expect(listed).toContain(`worktree ${world.to}`);
      expect(listed).not.toContain(`worktree ${world.wt}\n`);
      const moved = sh(lab, world.to, 'rev-parse', '--absolute-git-dir').trim();
      expect(readFileSync(path.join(moved, 'run-id'), 'utf8')).toBe('run-1\n');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGW-02] a move to a path that already exists fails and leaves the worktree where it was (invalid)',
    async () => {
      const world = build(lab);
      mkdirSync(world.to);
      writeFileSync(path.join(world.to, 'other.txt'), 'x\n');
      const result = await run(world.git.moveWorktree(world.wt, world.to));
      expect(failure(result)).toContain('the target must not exist');
      const relative = await run(world.git.moveWorktree('room', `${world.to}-2`));
      expect(failure(relative)).toContain('the paths must be absolute');
      expect(existsSync(path.join(world.wt, 'f.txt'))).toBe(true);
      expect(sh(lab, world.main, 'worktree', 'list', '--porcelain')).toContain(
        `worktree ${world.wt}`,
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGW-03] a worktree config with a filter is refused before the move and runs nothing (exceptional)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'extensions.worktreeConfig', 'true');
      const marker = script(lab, 'mvclean', 'cat');
      sh(lab, world.wt, 'config', '--worktree', 'filter.mv.clean', marker);
      writeFileSync(path.join(world.wt, '.gitattributes'), 'f.txt filter=mv\n');
      utimesSync(path.join(world.wt, 'f.txt'), new Date(0), new Date(0));
      sh(lab, world.wt, 'status', '--porcelain');
      writeFileSync(lab.markers, '');
      const result = await run(world.git.moveWorktree(world.wt, world.to));
      expect(failure(result)).toContain('git-config-refused');
      expect(markersOf(lab)).toStrictEqual([]);
      expect(existsSync(world.wt)).toBe(true);
    },
    LAB_TEST_MS,
  );
  it(
    '[ZGW-04] a move into a run folder that does not exist yet makes the folder and moves the worktree there (valid)',
    async () => {
      const world = build(lab);
      writeFileSync(path.join(world.wt, 'untracked.txt'), 'u\n');
      const to = path.join(lab.root, 'scratch', 'run-2', 'left-room-plan-14-scratch');
      expect(existsSync(path.dirname(to))).toBe(false);
      const result = await run(world.git.moveWorktree(world.wt, to));
      expect(result.kind).toBe('ok');
      expect(readFileSync(path.join(to, 'untracked.txt'), 'utf8')).toBe('u\n');
      expect(existsSync(world.wt)).toBe(false);
      expect(sh(lab, world.main, 'worktree', 'list', '--porcelain')).toContain(`worktree ${to}`);
    },
    LAB_TEST_MS,
  );
});
