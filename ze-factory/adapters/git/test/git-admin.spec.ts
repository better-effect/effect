import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import { adminTools, listedAdminsOf } from '../src/git-admin.ts';
import type { GitCall } from '../src/git-call.ts';

interface World {
  readonly root: string;
  readonly main: string;
  readonly tree: string;
  readonly admin: string;
  readonly calls: GitCall[];
}

function addTree(root: string, name: string): { readonly tree: string; readonly admin: string } {
  const tree = path.join(root, name);
  const admin = path.join(root, 'main', '.git', 'worktrees', name);
  mkdirSync(admin, { recursive: true });
  mkdirSync(tree, { recursive: true });
  writeFileSync(path.join(admin, 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(path.join(admin, 'commondir'), '../..\n');
  writeFileSync(path.join(admin, 'gitdir'), `${path.join(tree, '.git')}\n`);
  writeFileSync(path.join(tree, '.git'), `gitdir: ${admin}\n`);
  return { tree, admin };
}

function worldOf(): World {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'git-admin-')));
  return { root, main: path.join(root, 'main'), ...addTree(root, 'tree'), calls: [] };
}

function toolsOf(world: World) {
  return adminTools({
    mainClone: world.main,
    out: (call) =>
      op<{ errors: GitError }>('fake-out')(async () => {
        world.calls.push(call);
        return Promise.resolve(path.join(world.main, '.git'));
      }),
  });
}

async function adminOf(tools: ReturnType<typeof toolsOf>, folder: string) {
  const result = await run(tools.adminOf(folder));
  return result.kind === 'ok' ? (result.value ?? 'none') : 'failed';
}

describe('git admin folder: unit tests generated from this BDD description: Given a main clone with linked worktrees, When the adapter asks for the git folder of a folder, Then it reads the git file of the folder and the pointer back from the git folder and starts no git beyond the one read of the common folder (GADM-01), a change of the git file counts at the next ask (GADM-02), a folder that is not listed, a pointer to another worktree and a pointer out of the main clone give nothing (GADM-03, GADM-04), a relative pointer and a link to the worktree are resolved (GADM-05), and a git file with no pointer or a git folder that lacks its files gives nothing (GADM-06), and one read of the main clone gives the git folder of every worktree with no git call (GADM-07, GADM-08)', () => {
  const held: { world: World | undefined } = { world: undefined };
  const worldNow = (): World => {
    held.world ??= worldOf();
    return held.world;
  };
  beforeEach(() => {
    held.world = worldOf();
  });
  afterEach(() => {
    rmSync(worldNow().root, { recursive: true, force: true });
  });

  it('[GADM-01] many asks for two worktrees start git once, for the common folder (valid)', async () => {
    const world = worldNow();
    const second = addTree(world.root, 'second');
    const tools = toolsOf(world);
    for (let ask = 0; ask < 3; ask += 1) {
      expect(await adminOf(tools, world.tree)).toBe(world.admin);
      expect(await adminOf(tools, second.tree)).toBe(second.admin);
    }
    expect(await adminOf(tools, world.main)).toBe(path.join(world.main, '.git'));
    expect(world.calls.map((call) => call.args.at(-1))).toStrictEqual(['--git-common-dir']);
  });

  it('[GADM-02] a git file that changed is never trusted from an earlier ask, and a folder that the adapter remembers keeps its git folder until it forgets it (valid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    expect(await adminOf(tools, world.tree)).toBe(world.admin);
    writeFileSync(path.join(world.tree, '.git'), `gitdir: ${path.join(world.root, 'forged')}\n`);
    expect(await adminOf(tools, world.tree)).toBe('none');
    tools.remember(world.tree, world.admin);
    expect(await adminOf(tools, world.tree)).toBe(world.admin);
    tools.forget(world.tree);
    expect(await adminOf(tools, world.tree)).toBe('none');
  });

  it('[GADM-03] a folder with no git file and a folder that is missing give nothing (invalid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    const plain = path.join(world.root, 'plain');
    mkdirSync(plain);
    expect(await adminOf(tools, plain)).toBe('none');
    expect(await adminOf(tools, path.join(world.root, 'missing'))).toBe('none');
  });

  it('[GADM-04] a pointer to the git folder of another worktree and a pointer to a copy outside the main clone give nothing (invalid)', async () => {
    const world = worldNow();
    const second = addTree(world.root, 'second');
    const tools = toolsOf(world);
    writeFileSync(path.join(second.tree, '.git'), `gitdir: ${world.admin}\n`);
    expect(await adminOf(tools, second.tree)).toBe('none');
    const copy = path.join(world.root, 'copy');
    mkdirSync(copy);
    writeFileSync(path.join(copy, 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(path.join(copy, 'commondir'), '../main/.git\n');
    writeFileSync(path.join(copy, 'gitdir'), `${path.join(world.tree, '.git')}\n`);
    writeFileSync(path.join(world.tree, '.git'), `gitdir: ${copy}\n`);
    expect(await adminOf(tools, world.tree)).toBe('none');
  });

  it('[GADM-05] relative pointers in both files and an ask through a link give the real git folder (valid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    writeFileSync(path.join(world.tree, '.git'), 'gitdir: ../main/.git/worktrees/tree\n');
    writeFileSync(path.join(world.admin, 'gitdir'), '../../../../tree/.git\n');
    expect(await adminOf(tools, world.tree)).toBe(world.admin);
    const link = path.join(world.root, 'link');
    symlinkSync(world.tree, link);
    expect(await adminOf(tools, link)).toBe(world.admin);
  });

  it('[GADM-06] a git file with no pointer line, an empty one and a git folder with no HEAD give nothing (exceptional)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    for (const text of ['', 'gitdir:', 'something else\n']) {
      writeFileSync(path.join(world.tree, '.git'), text);
      expect(await adminOf(tools, world.tree)).toBe('none');
    }
    writeFileSync(path.join(world.tree, '.git'), `gitdir: ${world.admin}\n`);
    rmSync(path.join(world.admin, 'HEAD'));
    expect(await adminOf(tools, world.tree)).toBe('none');
  });

  it('[GADM-07] one read gives the git folder of each listed worktree (valid)', () => {
    const world = worldNow();
    const second = path.join(world.main, '.git', 'worktrees', 'second');
    mkdirSync(second);
    writeFileSync(path.join(second, 'gitdir'), '/work/second/.git\n');
    expect(listedAdminsOf(path.join(world.main, '.git'))).toStrictEqual(
      new Map([
        [world.tree, world.admin],
        ['/work/second', second],
      ]),
    );
  });

  it('[GADM-08] a folder that two git folders name, a broken pointer and a clone with no worktree give no entry (invalid, exceptional)', () => {
    const world = worldNow();
    const root = path.join(world.main, '.git', 'worktrees');
    mkdirSync(path.join(root, 'copy'));
    writeFileSync(path.join(root, 'copy', 'gitdir'), `${path.join(world.tree, '.git')}\n`);
    mkdirSync(path.join(root, 'empty'));
    expect(listedAdminsOf(path.join(world.main, '.git')).size).toBe(0);
    expect(listedAdminsOf(path.join(world.root, 'none')).size).toBe(0);
  });
});
