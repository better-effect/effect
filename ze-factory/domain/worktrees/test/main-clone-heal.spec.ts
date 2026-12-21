import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { fakeFiles, fakeGit } from '@better-effect/zf-testkit';
import type { FakeFiles, FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { healMainClone } from '../src/main-clone-heal.ts';
import type { HealOutcome } from '../src/main-clone-heal.ts';

const MAIN = '/fake/main';
const HOME = '/home/octo/.agent-director';
const NOW = Date.UTC(2026, 11, 21, 10, 5, 9);
const FOLDER = `${HOME}/main-clone-strays/20261221T100509Z`;
const STAGED = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1,2 @@\n 1\n+staged\n';
const WORKING =
  'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,3 @@\n 1\n staged\n+more\n';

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
});
