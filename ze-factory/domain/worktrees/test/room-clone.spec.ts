import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run, settle } from '@better-effect/kernel';
import { serialLock, valueOp } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { CLONE_SCRIPT, CLONE_SHELL, cloneRoom } from '../src/room-clone.ts';
import type { PoolSeed } from '../src/room-clone.ts';
import { makePoolRoom, poolRoomPathOf, refreshPoolRoom } from '../src/room-pool.ts';
import { poolMarkOf } from '../src/room-pool-text.ts';
import { HOOK_FILE } from '../src/prepare.ts';
import { MODULES_FILE } from '../src/room-reuse.ts';

const ROOT = '/main/.worktrees';
const MAIN = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const INSTANCE = 'inst-a';
const MARK = poolMarkOf('octo', 'mbp', Date.UTC(2026, 11, 25, 10, 0, 0));
const FROM = poolRoomPathOf(ROOT, poolMarkOf('octo', 'mbp', Date.UTC(2026, 11, 25, 9, 0, 0)));
const TO = poolRoomPathOf(ROOT, MARK);
const MODULES = createHash('sha256').update('modules').digest('hex');
const INPUTS = {
  projects: ['apps/website', 'packages/core'],
  steps: { 'build-lint': ['packages/core'], 'sync-website': ['apps/website'] },
};
const SEED: PoolSeed = {
  path: FROM,
  note: { sha: OLD, at: '2026-12-25T09:00:00.000Z', modules: MODULES, ...INPUTS },
};
const IGNORED = ['node_modules/', '.nx/', '.husky/_/', 'be-check.jsonl', 'notes/a.txt'];
const COPIED = ['node_modules', '.nx', '.husky/_'];
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function rigOf(
  patch: Parameters<typeof fakeGit>[0] = {},
  files: Readonly<Record<string, string>> = {},
) {
  const git = fakeGit({
    remote: { 'origin/main': MAIN },
    worktrees: [{ path: FROM, head: OLD, branch: undefined }],
    ignored: { [FROM]: IGNORED },
    ...patch,
  });
  const seeded = {
    [`${FROM}/${MODULES_FILE}`]: 'modules',
    [`${TO}/${MODULES_FILE}`]: 'modules',
    [`${TO}/${HOOK_FILE}`]: 'hook',
    ...files,
  };
  const memory = { ...memoryFolder(seeded), list: () => valueOp([]) };
  return { git, files: memory, exec: scriptedExec(), lock: serialLock() };
}

function inputOf() {
  return {
    path: TO,
    mark: MARK,
    instance: INSTANCE,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    runDir: '/main/runs/pool',
    signal: stopper().signal,
    times: { stepMs: {}, attempts: 1 },
    at: '2026-12-25T10:00:00.000Z',
    seed: SEED,
  };
}

function commandsOf(rig: ReturnType<typeof rigOf>): readonly string[] {
  return rig.exec.calls.map((call) =>
    call.command === CLONE_SHELL ? 'clone' : (call.args[0] ?? ''),
  );
}

function treesOnDisk(): { readonly from: string; readonly to: string } {
  const folder = mkdtempSync(path.join(tmpdir(), 'zf-room-clone-'));
  folders.push(folder);
  const from = path.join(folder, 'from');
  const to = path.join(folder, 'to');
  mkdirSync(path.join(from, 'node_modules/.bin'), { recursive: true });
  mkdirSync(path.join(from, 'packages/core/dist'), { recursive: true });
  mkdirSync(path.join(from, 'packages/gone/dist'), { recursive: true });
  mkdirSync(path.join(to, 'packages/core/dist'), { recursive: true });
  writeFileSync(path.join(from, 'node_modules/.bin/nx'), 'nx');
  writeFileSync(path.join(from, 'packages/core/dist/index.js'), 'new');
  writeFileSync(path.join(to, 'packages/core/dist/index.js'), 'old');
  writeFileSync(path.join(to, 'packages/core/dist/stale.js'), 'stale');
  return { from, to };
}

describe('room clone: unit tests generated from this BDD description: Given a ready room of the pool and a new room, When the new room copies the output of the ready one, Then only build output is copied, a room with no modules at its root is no source, the copy is one heavy job, the steps that the diff to main leaves valid are skipped, a room that moved, was taken or has other modules during the copy gives no copy, a stop and a room with no output copy nothing, and the script replaces an old output whole, skips a folder that the new tree lacks and brings no modules when a copy fails (ZRC-01 to ZRC-08)', () => {
  it('[ZRC-01] the copy is one heavy job over the build output only, and names no other ignored file (valid)', async () => {
    const rig = rigOf();
    expect(valueOf(await run(cloneRoom(rig, SEED, inputOf())))).toBe(true);
    expect(rig.exec.calls).toHaveLength(1);
    expect(rig.exec.calls[0]).toMatchObject({
      command: CLONE_SHELL,
      args: [CLONE_SCRIPT, FROM, TO, ...COPIED],
      cwd: TO,
      heavy: true,
    });
    expect(rig.exec.calls[0]?.env).toMatchObject({ GH_TOKEN: undefined });
  });

  it('[ZRC-02] a new room at a later main copies and then runs only the steps that the diff makes stale (valid)', async () => {
    const near = rigOf({ changed: ['docs/a.md'] });
    const made = valueOf(await run(makePoolRoom(near, inputOf())));
    expect(made).toMatchObject({ kind: 'ready', ran: 0, cloned: true, note: { sha: MAIN } });
    expect(commandsOf(near)).toStrictEqual(['clone']);
    const far = rigOf({ changed: ['pnpm-lock.yaml'] });
    expect(valueOf(await run(makePoolRoom(far, inputOf())))).toMatchObject({ ran: 4 });
    expect(commandsOf(far)).toStrictEqual(['clone', 'install', 'nx', 'nx', 'run']);
  });

  it('[ZRC-03] a room with no note copies in its refresh, and a room with a note refreshes in place with no copy (valid)', async () => {
    const standing = {
      worktrees: [
        { path: FROM, head: OLD, branch: undefined },
        { path: TO, head: OLD, branch: undefined },
      ],
      marks: { [TO]: MARK },
      instances: { [TO]: INSTANCE },
    };
    const bare = rigOf(standing);
    const from = { note: undefined, main: MAIN };
    expect(valueOf(await run(refreshPoolRoom(bare, inputOf(), from)))).toMatchObject({
      ran: 0,
      cloned: true,
    });
    const noted = rigOf({ ...standing, changed: ['pnpm-lock.yaml'] });
    await run(refreshPoolRoom(noted, inputOf(), { note: SEED.note, main: MAIN }));
    expect(commandsOf(noted)).toStrictEqual(['install', 'nx', 'nx', 'run']);
  });

  it('[ZRC-04] a source that is gone, moved, on a branch or with other modules is not copied (invalid)', async () => {
    for (const rig of [
      rigOf({ worktrees: [] }),
      rigOf({ worktrees: [{ path: FROM, head: MAIN, branch: undefined }] }),
      rigOf({ worktrees: [{ path: FROM, head: OLD, branch: 'issue-1' }] }),
      rigOf({}, { [`${FROM}/${MODULES_FILE}`]: 'other' }),
    ]) {
      expect(valueOf(await run(cloneRoom(rig, SEED, inputOf())))).toBe(false);
      expect(rig.exec.calls).toHaveLength(0);
    }
  });

  it('[ZRC-05] a source that a claim takes during the copy gives no copy, and the new room runs every step (invalid)', async () => {
    const rig = rigOf();
    const exec: Exec = (input) =>
      op<{ errors: ExecError }>('exec-with-claim')(async (ctx) => {
        if (input.command === CLONE_SHELL) {
          await ctx.use(settle(rig.git.moveWorktree(FROM, `${ROOT}/red-12`)));
        }
        return ctx.use(rig.exec(input));
      });
    const made = valueOf(await run(makePoolRoom({ ...rig, exec }, inputOf())));
    expect(made).toMatchObject({ kind: 'ready', ran: 4 });
    expect(made).not.toHaveProperty('cloned');
  });

  it('[ZRC-06] a stop, an output list that is empty or cannot be read, and a copy that did not bring the modules give no copy (exceptional)', async () => {
    const stop = stopper();
    stop.abort();
    const stopped = rigOf();
    const input = { ...inputOf(), signal: stop.signal };
    expect(valueOf(await run(cloneRoom(stopped, SEED, input)))).toBe(false);
    const empty = rigOf({ ignored: { [FROM]: ['be-check.jsonl', '.nx/'] } });
    expect(valueOf(await run(cloneRoom(empty, SEED, inputOf())))).toBe(false);
    const blind = rigOf();
    blind.git.failNext('ignored', 'bad index');
    expect(valueOf(await run(cloneRoom(blind, SEED, inputOf())))).toBe(false);
    for (const rig of [stopped, empty, blind]) expect(rig.exec.calls).toHaveLength(0);
    const half = rigOf({}, { [`${TO}/${MODULES_FILE}`]: 'half' });
    expect(valueOf(await run(cloneRoom(half, SEED, inputOf())))).toBe(false);
  });

  it.runIf(process.platform === 'darwin')(
    '[ZRC-07] the script replaces an old output whole and skips an output whose folder the new tree lacks (valid)',
    () => {
      const { from, to } = treesOnDisk();
      const paths = ['packages/core/dist', 'packages/gone/dist', 'node_modules'];
      execFileSync(CLONE_SHELL, [CLONE_SCRIPT, from, to, ...paths]);
      expect(readFileSync(path.join(to, 'packages/core/dist/index.js'), 'utf8')).toBe('new');
      expect(existsSync(path.join(to, 'packages/core/dist/stale.js'))).toBe(false);
      expect(existsSync(path.join(to, 'node_modules/.bin/nx'))).toBe(true);
      expect(existsSync(path.join(to, 'packages/gone'))).toBe(false);
      expect(existsSync(`${to}.clone`)).toBe(false);
    },
  );

  it('[ZRC-08] a source output that is missing ends the script with an error, and the tree has no modules, so that every step runs (exceptional)', () => {
    const { from, to } = treesOnDisk();
    rmSync(path.join(from, 'packages/core/dist'), { recursive: true });
    expect(() =>
      execFileSync(CLONE_SHELL, [CLONE_SCRIPT, from, to, 'packages/core/dist', 'node_modules'], {
        stdio: 'pipe',
      }),
    ).toThrow('Command failed');
    expect(existsSync(path.join(to, 'node_modules'))).toBe(false);
    expect(existsSync(`${to}.clone`)).toBe(false);
  });
});
