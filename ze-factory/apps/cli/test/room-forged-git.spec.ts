import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import { serialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { ROOM_PREPARED_FILE, acquireRoom } from '@better-effect/zf-worktrees';
import type { RoomAcquired, RoomAsk } from '@better-effect/zf-worktrees';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const MODULES_TEXT = 'layout: hoisted';
const INSTANCE = 'inst-a';

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('room reuse on real git: unit tests generated from this BDD description. Given a main clone, a room of a slot that an earlier order prepared and marked, and a model that can write the root of the room. When the model forges the .git file of the room so that it names a copy of the git folder, with a fake marker, a fake instance mark and a clean status, and the runner acquires the room for the next order. Then the forged room is never reused, its marker is never trusted, its prepare is not skipped, the room is kept untouched with a reason, the order gets a room of its own run, and an honest room is still reused with no prepare.', () => {
  let root = '';
  let main = '';
  let git: GitPort;

  const askOf = (runID: string, files: ReturnType<typeof memoryFolder>): RoomAsk => ({
    runID,
    instance: INSTANCE,
    path: path.join(root, 'slot-room'),
    fallback: path.join(root, `run-room-${runID}`),
    built: [],
    files,
    prepare: undefined,
  });

  const acquired = async (ask: RoomAsk): Promise<RoomAcquired> => {
    const outcome = await run(acquireRoom(git, serialLock(), ask));
    return outcome.kind === 'ok' ? outcome.value : panic(new Error(`acquire ${outcome.kind}`));
  };

  const prepared = async (room: string): Promise<void> => {
    const head = sh(room, 'rev-parse', 'HEAD');
    const hash = createHash('sha256').update(MODULES_TEXT).digest('hex');
    const written = await run(git.writeGitFile(room, ROOM_PREPARED_FILE, `${head}\n${hash}\n`));
    expect(written.kind).toBe('ok');
  };

  const filesOf = (room: string): ReturnType<typeof memoryFolder> =>
    memoryFolder({ [`${room}/node_modules/.modules.yaml`]: MODULES_TEXT });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-room-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    sh(main, 'add', 'file.txt');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADRF-01] an honest room that an earlier order prepared and marked is reused for the next order with its marker trusted (valid)', async () => {
    const room = path.join(root, 'slot-room');
    const first = await acquired(askOf('run-1', filesOf(room)));
    expect(first).toMatchObject({ kind: 'ready', path: room, how: 'made', prepared: false });
    await prepared(room);
    const second = await acquired(askOf('run-2', filesOf(room)));
    expect(second).toStrictEqual({
      kind: 'ready',
      path: room,
      how: 'reused',
      prepared: true,
      kept: [],
    });
  });

  it('[ADRF-02] a room whose .git file a model forged to name a copy of the git folder is never reused, its fake marker is not trusted, and the order gets a room of its own run (invalid)', async () => {
    const room = path.join(root, 'slot-room');
    await acquired(askOf('run-1', filesOf(room)));
    const admin = sh(room, 'rev-parse', '--absolute-git-dir');
    const copy = path.join(root, 'fake-admin');
    cpSync(admin, copy, { recursive: true });
    writeFileSync(path.join(copy, 'commondir'), `${path.join(main, '.git')}\n`);
    writeFileSync(path.join(copy, 'room-prepared'), 'fake\n');
    writeFileSync(path.join(room, '.git'), `gitdir: ${copy}\n`);
    const second = await acquired(askOf('run-2', filesOf(room)));
    const fallback = path.join(root, 'run-room-run-2');
    expect(second).toMatchObject({ kind: 'ready', path: fallback, how: 'made', prepared: false });
    expect(second.kind === 'ready' ? second.kept.map((each) => each.path) : []).toStrictEqual([
      room,
    ]);
    expect(readFileSync(path.join(room, '.git'), 'utf8')).toBe(`gitdir: ${copy}\n`);
    expect(existsSync(room)).toBe(true);
    expect(sh(main, 'worktree', 'list')).toContain(room);
  });

  it('[ADRF-03] a forged room whose fake git folder claims the marker of this runner and a clean status is still kept, because the main clone lists another git folder for it (invalid)', async () => {
    const room = path.join(root, 'slot-room');
    await acquired(askOf('run-1', filesOf(room)));
    await prepared(room);
    const admin = sh(room, 'rev-parse', '--absolute-git-dir');
    const copy = path.join(root, 'fake-admin-ok');
    cpSync(admin, copy, { recursive: true });
    writeFileSync(path.join(copy, 'commondir'), `${path.join(main, '.git')}\n`);
    writeFileSync(path.join(room, '.git'), `gitdir: ${copy}\n`);
    writeFileSync(path.join(room, 'file.txt'), 'tampered source\n');
    sh(room, '--git-dir', copy, '--work-tree', room, 'add', 'file.txt');
    sh(room, '--git-dir', copy, '--work-tree', room, 'commit', '-m', 'tamper');
    const hash = createHash('sha256').update(MODULES_TEXT).digest('hex');
    const fakeHead = sh(room, '--git-dir', copy, 'rev-parse', 'HEAD');
    writeFileSync(path.join(copy, 'room-prepared'), `${fakeHead}\n${hash}\n`);
    const second = await acquired(askOf('run-2', filesOf(room)));
    expect(second).toMatchObject({ kind: 'ready', how: 'made' });
    expect(second.kind === 'ready' ? second.path : room).not.toBe(room);
    expect(readFileSync(path.join(room, 'file.txt'), 'utf8')).toBe('tampered source\n');
  });
});
