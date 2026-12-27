import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { fakeFiles, fakeGit } from '@better-effect/zf-testkit';
import type { FakeFiles, FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { healMainClone } from '../src/main-clone-heal.ts';
import type { HealOutcome } from '../src/main-clone-heal.ts';

const MAIN = '/fake/main';
const HOME = '/home/octo/.agent-director';
const NOW = Date.UTC(2026, 11, 24, 10, 5, 9);
const FOLDER = `${HOME}/main-clone-strays/20261224T100509000Z`;
const HEADERS = (...paths: readonly string[]): string =>
  paths.map((each) => `diff --git a/${each} b/${each}\n--- a/${each}\n+++ b/${each}\n`).join('');

interface Rig {
  readonly git: FakeGit;
  readonly files: FakeFiles;
}

function raw(...entries: readonly string[]): string {
  return `${entries.join('\0')}\0`;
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

function ignoredReadsOf(rig: Rig): readonly (readonly unknown[])[] {
  return rig.git.calls.filter((call) => call.method === 'ignoredIn').map((call) => call.args);
}

const REFUSED_CALLS: readonly string[] = Object.freeze([
  'strayStatus',
  'operationIn',
  'ignoredIn',
  'ignoredIn',
]);

describe('main clone heal and ignored files: unit tests generated from this BDD description: Given a main clone with a changed tracked path and ignored files, When the heal runs, Then it reads the ignored files at and under each restore path and the ignored files in the folders above each restore path before any save, it refuses with ignored-path and the ignored path when an ignored file is at or under a restore path or an ignored file stands where a restore path needs a folder, so that nothing is saved, restored or moved, it heals when the ignored files only sit beside the restore paths, it reads no ignored file when there is nothing to restore, and a failed read of the ignored files refuses the heal with the git text (MCHI-01)', () => {
  it('[MCHI-01] an ignored file under a tracked path that became a folder refuses the heal before any save, restore or move (invalid)', async () => {
    const rig = rigOf({ strayStatuses: [raw(' D a')], ignoredFiles: ['a/ignored'] });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'ignored-path: a/ignored',
      folder: undefined,
    });
    expect(methodsOf(rig)).toStrictEqual(REFUSED_CALLS);
    expect(rig.files.runFiles()).toStrictEqual({});
    expect(rig.files.movedStrays).toStrictEqual([]);
  });

  it('[MCHI-02] an ignored file where a restore path needs a folder refuses the heal, and the folders above are read folded (invalid)', async () => {
    const rig = rigOf({ strayStatuses: [raw(' D p/q/b')], ignoredFiles: ['p/q'] });
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'ignored-path: p/q',
      folder: undefined,
    });
    expect(ignoredReadsOf(rig)).toStrictEqual([
      [MAIN, ['p/q/b'], false],
      [MAIN, ['p', 'p/q'], true],
    ]);
    expect(methodsOf(rig)).not.toContain('restorePaths');
  });

  it('[MCHI-03] ignored files beside the restore path and an ignored folder above it do not stop the heal (valid)', async () => {
    const rig = rigOf({
      strayStatuses: [raw('M  d/a.txt'), ''],
      ignoredFiles: ['d/a.txt.bak', 'd/build/', 'a.txt'],
      diffCached: `${HEADERS('d/a.txt')}@@ -1 +1 @@\n-1\n+2\n`,
    });
    expect(await heal(rig)).toStrictEqual({ kind: 'healed', files: 1, folder: FOLDER });
  });

  it('[MCHI-04] a heal with only untracked files reads no ignored file (valid)', async () => {
    const rig = rigOf(
      { strayStatuses: [raw('?? u.txt'), ''], ignoredFiles: ['u.txt.bak'] },
      { [`${MAIN}/u.txt`]: 'x' },
    );
    expect(await heal(rig)).toStrictEqual({ kind: 'healed', files: 1, folder: FOLDER });
    expect(methodsOf(rig)).not.toContain('ignoredIn');
  });

  it('[MCHI-05] a failed read of the ignored files refuses the heal with the git text before any save (exceptional)', async () => {
    const rig = rigOf({ strayStatuses: [raw('M  a.txt')] });
    rig.git.failNext('ignoredIn', 'no repo');
    expect(await heal(rig)).toStrictEqual({
      kind: 'failed',
      reason: 'ignored-failed: fake ignoredIn failed',
      folder: undefined,
    });
    expect(methodsOf(rig)).toStrictEqual(['strayStatus', 'operationIn', 'ignoredIn']);
    expect(rig.files.runFiles()).toStrictEqual({});
  });
});
