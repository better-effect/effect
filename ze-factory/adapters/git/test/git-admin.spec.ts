import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import { ADMIN_CHECK_MS, adminTools, listedAdminsOf } from '../src/git-admin.ts';
import type { GitCall } from '../src/git-call.ts';

interface World {
  readonly root: string;
  readonly main: string;
  readonly tree: string;
  readonly admin: string;
  readonly calls: GitCall[];
  readonly clock: { at: number };
  readonly answer: { code: number; stdout: string };
}

function worldOf(): World {
  const root = mkdtempSync(path.join(tmpdir(), 'git-admin-'));
  const main = path.join(root, 'main');
  const tree = path.join(root, 'tree');
  const admin = path.join(main, '.git', 'worktrees', 'tree');
  mkdirSync(admin, { recursive: true });
  mkdirSync(tree, { recursive: true });
  writeFileSync(path.join(admin, 'gitdir'), `${path.join(tree, '.git')}\n`);
  writeFileSync(path.join(tree, '.git'), `gitdir: ${admin}\n`);
  return {
    root,
    main,
    tree,
    admin,
    calls: [],
    clock: { at: 1000 },
    answer: { code: 0, stdout: `${admin}\n` },
  };
}

function toolsOf(world: World) {
  return adminTools({
    mainClone: world.main,
    now: () => world.clock.at,
    out: () =>
      op<{ errors: GitError }>('fake-out')(async () =>
        Promise.resolve(path.join(world.main, '.git')),
      ),
    raw: (call) =>
      op<{ errors: GitError }>('fake-raw')(async () => {
        world.calls.push(call);
        return Promise.resolve({
          code: world.answer.code,
          stdout: world.answer.stdout,
          stderr: '',
        });
      }),
  });
}

async function adminOf(tools: ReturnType<typeof toolsOf>, folder: string) {
  const result = await run(tools.adminOf(folder));
  return result.kind === 'ok' ? path.basename(result.value ?? 'none') : 'failed';
}

describe('git admin folder: unit tests generated from this BDD description: Given a main clone that lists one worktree and a git that prints the git folder of a worktree, When the adapter asks for the git folder of a folder many times, Then the folder that git printed and the main clone lists is checked once and reused for 30 seconds, it is checked again after that time and after the adapter forgets the folder, a folder that the main clone does not list gives nothing and asks git nothing, and an answer that fails or names another folder is never kept (GADM-01), and one read of the main clone gives the git folder of every worktree with no git call (GADM-06, GADM-07)', () => {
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

  it('[GADM-01] three asks within 30 seconds run git once, and the ask after 30 seconds runs it again (valid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    expect(await adminOf(tools, world.tree)).toBe('tree');
    world.clock.at += ADMIN_CHECK_MS - 1;
    expect(await adminOf(tools, world.tree)).toBe('tree');
    expect(await adminOf(tools, world.tree)).toBe('tree');
    expect(world.calls).toHaveLength(1);
    world.clock.at += 1;
    expect(await adminOf(tools, world.tree)).toBe('tree');
    expect(world.calls).toHaveLength(2);
  });

  it('[GADM-02] after the adapter forgets the folder, the next ask runs git again (valid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    await adminOf(tools, world.tree);
    tools.forget(world.tree);
    await adminOf(tools, world.tree);
    expect(world.calls).toHaveLength(2);
  });

  it('[GADM-05] a git file of the folder that changed since the check is never trusted: the next ask runs git again, also within 30 seconds, and a folder with no readable git file is checked at every ask (invalid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    await adminOf(tools, world.tree);
    writeFileSync(path.join(world.tree, '.git'), `gitdir: ${path.join(world.root, 'forged')}\n`);
    world.answer.stdout = `${path.join(world.root, 'forged')}\n`;
    expect(await adminOf(tools, world.tree)).toBe('none');
    expect(world.calls).toHaveLength(2);
    rmSync(path.join(world.tree, '.git'));
    world.answer.stdout = `${world.admin}\n`;
    await adminOf(tools, world.tree);
    await adminOf(tools, world.tree);
    expect(world.calls).toHaveLength(4);
  });

  it('[GADM-03] a folder that the main clone does not list gives nothing and runs no git (invalid)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    expect(await adminOf(tools, path.join(world.root, 'other'))).toBe('none');
    expect(world.calls).toHaveLength(0);
  });

  it('[GADM-04] a git that fails or prints another folder gives nothing, and nothing is kept: each ask runs git again (exceptional)', async () => {
    const world = worldNow();
    const tools = toolsOf(world);
    world.answer.code = 128;
    expect(await adminOf(tools, world.tree)).toBe('none');
    world.answer.code = 0;
    world.answer.stdout = `${path.join(world.root, 'elsewhere')}\n`;
    expect(await adminOf(tools, world.tree)).toBe('none');
    world.answer.stdout = `${world.admin}\n`;
    expect(await adminOf(tools, world.tree)).toBe('tree');
    expect(world.calls).toHaveLength(3);
  });

  it('[GADM-06] one read gives the git folder of each listed worktree (valid)', () => {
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

  it('[GADM-07] a folder that two git folders name, a broken pointer and a clone with no worktree give no entry (invalid, exceptional)', () => {
    const world = worldNow();
    const root = path.join(world.main, '.git', 'worktrees');
    mkdirSync(path.join(root, 'copy'));
    writeFileSync(path.join(root, 'copy', 'gitdir'), `${path.join(world.tree, '.git')}\n`);
    mkdirSync(path.join(root, 'empty'));
    expect(listedAdminsOf(path.join(world.main, '.git')).size).toBe(0);
    expect(listedAdminsOf(path.join(world.root, 'none')).size).toBe(0);
  });
});
