import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { fakeFiles, fakeGit } from '@better-effect/zf-testkit';
import type { FakeFiles, FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { healMainClone } from '../src/main-clone-heal.ts';
import type { HealOutcome } from '../src/main-clone-heal.ts';

const MAIN = '/fake/main';
const HOME = '/home/octo/.agent-director';
const NOW = Date.UTC(2026, 11, 21, 10, 5, 9);
const FOLDER = `${HOME}/main-clone-strays/20261221T100509000Z`;
const HEADERS = (...paths: readonly string[]): string =>
  paths.map((each) => `diff --git a/${each} b/${each}\n--- a/${each}\n+++ b/${each}\n`).join('');
const STAGED = `${HEADERS('a.txt', 'new file.txt', 'new name.txt', 'old name.txt')}@@ -1 +1,2 @@\n 1\n+staged\n`;
const WORKING = `${HEADERS('a.txt')}@@ -1,2 +1,3 @@\n 1\n staged\n+more\n`;

const failingRead = op<{ errors: GitError }>('failing-read')(async (ctx) =>
  Promise.resolve(ctx.fail(new GitError({ message: 'boom', args: [], stderr: 'boom' }))),
);

function raw(...entries: readonly string[]): string {
  return `${entries.join('\0')}\0`;
}

interface Rig {
  readonly git: FakeGit;
  readonly files: FakeFiles;
}

function rigOf(seed: GitSeed, strayFiles: Readonly<Record<string, string>> = {}): Rig {
  return { git: fakeGit(seed), files: fakeFiles({ strayFiles }) };
}

async function heal(rig: Rig): Promise<HealOutcome> {
  const result = await healMainClone({
    git: rig.git,
    files: rig.files,
    mainClone: MAIN,
    home: HOME,
    now: NOW,
  })({});
  return result.kind === 'ok' ? result.value : unreachable(`the heal ended with ${result.kind}`);
}

function methodsOf(rig: Rig): readonly string[] {
  return rig.git.calls.map((call) => call.method);
}

function restoresOf(rig: Rig): readonly (readonly unknown[])[] {
  return rig.git.calls.filter((call) => call.method === 'restorePaths').map((call) => call.args);
}

describe('main clone heal: unit tests generated from this BDD description: Given a main clone that shows changed paths and a runner home, When the heal runs, Then it first saves the staged patch, the working patch, the status and a copy of each untracked file into a new folder of the home, only after the whole save it restores exactly the listed tracked paths from HEAD and moves the untracked files, it reads the status again and answers healed with the count and the folder, and when a save step fails, a patch is empty while the status is not, a path is unsafe, a restore fails or the clone stays dirty, it answers failed with the reason and restores or moves nothing more, and a clean clone costs one status read (ADMH-01)', () => {
  it('[ADMH-01] staged adds and modifications are saved as patches and then restored with the listed paths only (valid)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('A  new file.txt', 'MM a.txt'), ''],
      diffCached: STAGED,
      diffWorking: WORKING,
    });
    expect(await heal(rig)).toStrictEqual({ kind: 'healed', files: 2, folder: FOLDER });
    expect(rig.files.runFiles()).toStrictEqual({
      [`${FOLDER}/staged.patch`]: STAGED,
      [`${FOLDER}/working.patch`]: WORKING,
      [`${FOLDER}/status.txt`]: 'A  new file.txt\nMM a.txt\n',
    });
    expect(methodsOf(rig)).toStrictEqual([
      'strayStatus',
      'operationIn',
      'ignoredIn',
      'ignoredIn',
      'diffCached',
      'diffWorking',
      'diffCached',
      'diffWorking',
      'restorePaths',
      'strayStatus',
    ]);
    expect(restoresOf(rig)).toStrictEqual([[MAIN, ['new file.txt', 'a.txt']]]);
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[ADMH-02] an untracked file is copied into the strays folder and then moved, and no restore runs for it (valid)', async () => {
    const file = `${MAIN}/u v.txt`;
    const rig = rigOf({ strayStatuses: [raw('?? u v.txt'), ''] }, { [file]: 'hello' });
    expect(await heal(rig)).toStrictEqual({ kind: 'healed', files: 1, folder: FOLDER });
    expect(rig.files.runFiles()[`${FOLDER}/untracked/u v.txt`]).toBe('hello');
    expect(rig.files.runFiles()[`${FOLDER}/untracked.txt`]).toBe('u v.txt\n');
    expect(rig.files.movedStrays).toStrictEqual([file]);
    expect(methodsOf(rig)).not.toContain('restorePaths');
  });

  it('[ADMH-03] a staged rename restores the new path and the old path, and a path with spaces stays whole (valid)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('R  new name.txt', 'old name.txt'), ''],
      diffCached: STAGED,
    });
    expect(await heal(rig)).toStrictEqual({ kind: 'healed', files: 1, folder: FOLDER });
    expect(restoresOf(rig)).toStrictEqual([[MAIN, ['new name.txt', 'old name.txt']]]);
  });
  it('[ADMH-04] a clean clone costs one status read and nothing else (valid)', async () => {
    const rig = rigOf({ strayStatuses: [''] });
    expect(await heal(rig)).toStrictEqual({ kind: 'clean' });
    expect(methodsOf(rig)).toStrictEqual(['strayStatus']);
    expect(rig.files.runFiles()).toStrictEqual({});
  });
  it('[ADMH-05] a failed diff means a failed save, so that nothing is restored and no file is moved (invalid)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('MM a.txt')],
      diffCached: STAGED,
      diffWorking: WORKING,
    });
    rig.git.failNext('diffCached', 'boom');
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'save-failed: fake diffCached failed',
      folder: FOLDER,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[ADMH-06] empty patches while the status lists a tracked path stop the heal: nothing is restored (invalid)', async () => {
    const rig = rigOf({ strayStatuses: [raw('MM a.txt')] });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'empty-patch',
      folder: FOLDER,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
    expect(rig.files.runFiles()).toStrictEqual({});
  });

  it('[ADMH-07] a failed copy of an untracked file stops the heal before any restore or move (invalid)', async () => {
    const rig = rigOf(
      { strayStatuses: [raw('MM a.txt', '?? u.txt')], diffCached: STAGED, diffWorking: WORKING },
      { [`${MAIN}/u.txt`]: 'x' },
    );
    rig.files.failNextCopy();
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'save-failed: fake copy failed',
      folder: FOLDER,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[ADMH-08] a failed restore answers failed with the git text and moves no untracked file (exceptional)', async () => {
    const rig = rigOf(
      { strayStatuses: [raw('MM a.txt', '?? u.txt')], diffCached: STAGED, diffWorking: WORKING },
      { [`${MAIN}/u.txt`]: 'x' },
    );
    rig.git.failNext('restorePaths', 'locked');
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'restore-failed: fake restorePaths failed',
      folder: FOLDER,
    });
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[ADMH-09] a clone that still shows changes after the restore answers failed with the count (exceptional)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('MM a.txt'), raw('MM a.txt')],
      diffCached: STAGED,
      diffWorking: WORKING,
    });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'still-dirty: 1',
      folder: FOLDER,
    });
  });

  it('[ADMH-10] an unsafe path stops the heal before any diff, copy or restore (invalid)', async () => {
    const rig = rigOf({ strayStatuses: [raw('?? ../outside.txt')] });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'unsafe-path: ../outside.txt',
      folder: undefined,
    });
    expect(methodsOf(rig)).toStrictEqual(['strayStatus']);
  });

  it('[ADMH-11] a status text that does not parse and a status read that fails stop the heal with no folder (exceptional)', async () => {
    const cut = rigOf({ strayStatuses: ['M\0'] });
    expect(await heal(cut)).toStrictEqual({
      kind: 'failed',
      reason: 'status-unreadable',
      folder: undefined,
    });
    const broken = rigOf({ strayStatuses: [raw('MM a.txt')] });
    broken.git.failNext('strayStatus', 'no repo');
    expect(await heal(broken)).toStrictEqual({
      kind: 'failed',
      reason: 'status-failed: fake strayStatus failed',
      folder: undefined,
    });
    expect(methodsOf(broken)).toStrictEqual(['strayStatus']);
  });

  it('[ADMH-12] an untracked file that is gone before its copy stops the heal at the save, so that nothing is moved (exceptional)', async () => {
    const rig = rigOf({ strayStatuses: [raw('?? gone.txt'), ''] });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'save-failed: no such file',
      folder: FOLDER,
    });
    expect(rig.files.movedStrays).toStrictEqual([]);
  });
  it('[ADMH-13] an unmerged entry of any kind refuses the heal at once: nothing is saved, restored or moved (invalid)', async () => {
    for (const code of ['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']) {
      const rig = rigOf({ strayStatuses: [raw('MM a.txt', `${code} conflict.txt`)] });
      expect(await heal(rig)).toStrictEqual({
        kind: 'failed',
        reason: 'unmerged: conflict.txt',
        folder: undefined,
      });
      expect(methodsOf(rig)).toStrictEqual(['strayStatus']);
      expect(rig.files.runFiles()).toStrictEqual({});
    }
  });

  it('[ADMH-14] a merge, rebase, cherry-pick or revert in progress refuses the heal before any diff, save or restore (invalid)', async () => {
    for (const operation of [
      'MERGE_HEAD',
      'REBASE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'rebase-merge',
      'rebase-apply',
    ]) {
      const rig = rigOf({ strayStatuses: [raw('MM a.txt')], operation });
      expect(await heal(rig)).toStrictEqual({
        kind: 'failed',
        reason: `operation-in-progress: ${operation}`,
        folder: undefined,
      });
      expect(methodsOf(rig)).toStrictEqual(['strayStatus', 'operationIn']);
      expect(rig.files.runFiles()).toStrictEqual({});
    }
  });

  it('[ADMH-15] a git dir that cannot be read refuses the heal with the git text (exceptional)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('MM a.txt')],
      diffCached: STAGED,
      diffWorking: WORKING,
    });
    rig.git.failNext('operationIn', 'no git dir');
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'git-dir-failed: fake operationIn failed',
      folder: undefined,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
  });

  it('[ADMH-16] a staged or working diff that differs from the saved patch just before the restore aborts: nothing is restored or moved (exceptional)', async () => {
    const edited = `${WORKING}+edited by a person\n`;
    const working = rigOf(
      {
        strayStatuses: [raw('MM a.txt', '?? u.txt')],
        diffCached: STAGED,
        diffWorking: [WORKING, edited],
      },
      { [`${MAIN}/u.txt`]: 'x' },
    );
    expect(await heal(working)).toStrictEqual({
      kind: 'failed',
      reason: 'changed-during-heal',
      folder: FOLDER,
    });
    expect(methodsOf(working)).not.toContain('restorePaths');
    expect(working.files.movedStrays).toStrictEqual([]);
    const staged = rigOf({
      strayStatuses: [raw('MM a.txt')],
      diffCached: [STAGED, `${STAGED}+edited\n`],
      diffWorking: WORKING,
    });
    expect(await heal(staged)).toStrictEqual({
      kind: 'failed',
      reason: 'changed-during-heal',
      folder: FOLDER,
    });
    expect(methodsOf(staged)).not.toContain('restorePaths');
  });

  it('[ADMH-17] the second read of the diffs gets the listed paths, and a failed second read aborts with nothing restored (valid, exceptional)', async () => {
    const seed = { strayStatuses: [raw('MM a.txt'), ''], diffCached: STAGED, diffWorking: WORKING };
    const rig = rigOf(seed);
    await heal(rig);
    const reads = rig.git.calls.filter(
      (call) => call.method === 'diffCached' || call.method === 'diffWorking',
    );
    expect(reads.map((call) => call.args)).toStrictEqual([
      [MAIN, ['a.txt']],
      [MAIN, ['a.txt']],
      [MAIN, ['a.txt']],
      [MAIN, ['a.txt']],
    ]);
    const broken = rigOf(seed);
    let cached = 0;
    const git: GitPort = {
      ...broken.git,
      diffCached: (cwd, paths) => {
        cached += 1;
        return cached === 2 ? failingRead : broken.git.diffCached(cwd, paths);
      },
    };
    const result = await healMainClone({
      git,
      files: broken.files,
      mainClone: MAIN,
      home: HOME,
      now: NOW,
    })({});
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual({
      kind: 'failed',
      reason: 'recheck-failed: boom',
      folder: FOLDER,
    });
    expect(methodsOf(broken)).not.toContain('restorePaths');
  });

  it('[ADMH-18] a tracked path with no diff --git header in a saved patch aborts before any save or restore (invalid)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('MM a.txt', 'M  b.txt')],
      diffCached: STAGED,
      diffWorking: WORKING,
    });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'no-patch-header: b.txt',
      folder: FOLDER,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
    expect(rig.files.runFiles()).toStrictEqual({});
  });

  it('[ADMH-19] two heals in the same instant make two different strays folders (valid)', async () => {
    const seed = { strayStatuses: [raw('MM a.txt'), ''], diffCached: STAGED, diffWorking: WORKING };
    const first = rigOf(seed);
    const one = await heal(first);
    const two = await heal({ git: fakeGit(seed), files: first.files });
    expect(one).toStrictEqual({ kind: 'healed', files: 1, folder: FOLDER });
    expect(two).toStrictEqual({ kind: 'healed', files: 1, folder: `${FOLDER}-1` });
    expect(Object.keys(first.files.runFiles())).toContain(`${FOLDER}-1/staged.patch`);
  });
  it('[MCHL-01] a path that git rm --cached made both a staged deletion and an untracked file refuses the heal after one status read, with equal or different content: nothing is saved, restored or moved (invalid)', async () => {
    for (const text of ['same as HEAD', 'edited after the rm']) {
      const rig = rigOf(
        { strayStatuses: [raw('D  x.txt', '?? x.txt')] },
        { [`${MAIN}/x.txt`]: text },
      );
      expect(await heal(rig)).toStrictEqual({
        kind: 'failed',
        reason: 'tracked-and-untracked: x.txt',
        folder: undefined,
      });
      expect(methodsOf(rig)).toStrictEqual(['strayStatus']);
      expect(rig.files.runFiles()).toStrictEqual({});
      expect(rig.files.movedStrays).toStrictEqual([]);
    }
  });
  it('[MCHL-02] a saved patch with a replacement character, a sign that git printed bytes that are not UTF-8, refuses the heal before any save, restore or move (invalid)', async () => {
    const damaged = `${HEADERS('l1.txt')}@@ -1 +1 @@\n-caf\uFFFD\n+cafe\n`;
    const rig = rigOf({
      strayStatuses: [raw('M  l1.txt', 'MM a.txt'), ''],
      diffCached: `${STAGED}${damaged}`,
      diffWorking: WORKING,
    });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'lossy-patch: l1.txt',
      folder: FOLDER,
    });
    expect(methodsOf(rig)).not.toContain('restorePaths');
    expect(rig.files.runFiles()).toStrictEqual({});
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[MCHL-03] a status path with a replacement character, tracked or untracked, refuses the heal after one status read: nothing is saved, restored or moved (invalid, exceptional)', async () => {
    for (const entry of ['M  caf\uFFFD.txt', '?? caf\uFFFD.txt']) {
      const rig = rigOf({ strayStatuses: [raw(entry)] }, { [`${MAIN}/caf\uFFFD.txt`]: 'x' });
      expect(await heal(rig)).toStrictEqual({
        kind: 'failed',
        reason: 'lossy-path: caf\uFFFD.txt',
        folder: undefined,
      });
      expect(methodsOf(rig)).toStrictEqual(['strayStatus']);
      expect(rig.files.runFiles()).toStrictEqual({});
      expect(rig.files.movedStrays).toStrictEqual([]);
    }
  });
});
