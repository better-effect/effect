import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec } from '@better-effect/zf-testkit';
import {
  INSTALLED_LOCK,
  INSTALL_STAMP_FILE,
  installMatches,
  sameLinks,
  sameLock,
} from '../src/install-match.ts';
import { HOOK_FILE, prepareWorktree } from '../src/prepare.ts';

const TREE = '/main/.worktrees/red-12';
const RUN_DIR = '/main/runs/run';
const OLD = 'b'.repeat(40);
const HEAD = 'a'.repeat(40);
const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n  .: {}\n";
const WANTED = `---\nlockfileVersion: '9.0'\n\n---\n${LOCK}`;
const STAMP = `${TREE}::${INSTALL_STAMP_FILE}`;
const PACKAGE = 'packages/core/package.json';
const BASE = { name: 'core', dependencies: { zod: '1.0.0' }, scripts: { test: 'a' } };
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';

type Seed = NonNullable<Parameters<typeof fakeGit>[0]>;

function placeOf(
  patch: { readonly git?: Seed; readonly files?: Readonly<Record<string, string>> } = {},
) {
  const git = fakeGit({
    worktrees: [{ path: TREE, head: HEAD, branch: undefined }],
    gitFiles: { [STAMP]: `${OLD}\n` },
    changed: ['packages/core/src/a.ts'],
    ...patch.git,
  });
  const files = memoryFolder({
    [`${TREE}/${HOOK_FILE}`]: 'hook',
    [`${TREE}/pnpm-lock.yaml`]: WANTED,
    [`${TREE}/${INSTALLED_LOCK}`]: LOCK,
    ...patch.files,
  });
  return { git, files, worktree: TREE };
}

async function matches(patch: Parameters<typeof placeOf>[0] = {}): Promise<boolean> {
  return valueOf(await run(installMatches(placeOf(patch))));
}

function edited(after: unknown): Parameters<typeof placeOf>[0] {
  return {
    git: { changed: [PACKAGE], files: { [`${OLD}:${PACKAGE}`]: JSON.stringify(BASE) } },
    files: { [`${TREE}/${PACKAGE}`]: JSON.stringify(after) },
  };
}

function prepared(place: ReturnType<typeof placeOf>, on: boolean, code = 0) {
  const exec = scriptedExec({ [INSTALL]: [code] });
  const done = run(
    prepareWorktree(exec, place.files, {
      git: place.git,
      worktree: TREE,
      mainClone: '/main',
      nxCacheFolder: '.nx/cache',
      runDir: RUN_DIR,
      signal: { aborted: false },
      times: { stepMs: {}, attempts: 1, waitsMs: [], skipMatchedInstall: on },
      steps: ['install'],
    }),
  );
  return { exec, done };
}

async function stampOf(place: ReturnType<typeof placeOf>): Promise<string | undefined> {
  return valueOf(await run(place.git.readGitFile(TREE, INSTALL_STAMP_FILE)));
}

describe('install that matches the lockfile: unit tests generated from this BDD description: Given a worktree with a stamp of its last good install, When the prepare comes to the install step with the key skipMatchedInstall, Then it runs no install when the installed lockfile equals the lockfile of the branch and no manifest since the stamp changes the links, a package file that changed only its scripts or its exports still matches, another dependency, an install script, a changed lockfile, a new untracked folder, a missing stamp or an unreadable file runs the install, a good install writes the stamp, an install that fails leaves no stamp, and without the key every install runs and no stamp is written (IMAT-01 to IMAT-08)', () => {
  it('[IMAT-01] equal lockfiles and no changed manifest match, with and without the first document of the lockfile (valid)', async () => {
    expect(await matches()).toBe(true);
    expect(sameLock(LOCK, LOCK)).toBe(true);
    expect(sameLock(WANTED, `${LOCK}packages: {}\n`)).toBe(false);
    expect(sameLock('', '')).toBe(false);
    expect(sameLock(undefined, LOCK)).toBe(false);
  });

  it('[IMAT-02] a package file with other scripts, exports or description matches, and one with other links does not (valid, invalid)', async () => {
    const scripts = { ...BASE, scripts: { test: 'b' }, exports: { '.': './a.js' } };
    expect(await matches(edited(scripts))).toBe(true);
    expect(await matches(edited({ ...BASE, dependencies: { zod: '2.0.0' } }))).toBe(false);
    expect(await matches(edited({ ...BASE, scripts: { postinstall: 'node a.js' } }))).toBe(false);
    expect(await matches(edited({ ...BASE, bin: './cli.js' }))).toBe(false);
  });

  it('[IMAT-03] a changed lockfile, workspace file or untracked folder does not match (invalid)', async () => {
    expect(await matches({ git: { changed: ['pnpm-lock.yaml'] } })).toBe(false);
    expect(await matches({ git: { changed: ['pnpm-workspace.yaml'] } })).toBe(false);
    expect(await matches({ git: { status: ['?? packages/new/'] } })).toBe(false);
    expect(await matches({ git: { status: ['?? notes.txt'] } })).toBe(true);
    expect(await matches({ files: { [`${TREE}/${INSTALLED_LOCK}`]: 'other: 1\n' } })).toBe(false);
  });

  it('[IMAT-04] a missing stamp, a missing port, an unknown commit and a package file that is no JSON do not match (exceptional)', async () => {
    expect(await matches({ git: { gitFiles: {} } })).toBe(false);
    const { git, ...rest } = placeOf();
    const small = { status: git.status };
    expect(valueOf(await run(installMatches({ ...rest, git: small })))).toBe(false);
    expect(valueOf(await run(installMatches({ ...rest, git: undefined })))).toBe(false);
    expect(await matches({ git: { changed: [PACKAGE] } })).toBe(false);
    expect(sameLinks('{', '{')).toBe(false);
    expect(sameLinks('[]', '[]')).toBe(false);
  });

  it('[IMAT-05] the prepare runs no install for a match, writes why in the log and moves the stamp to the head (valid)', async () => {
    const place = placeOf();
    const { exec, done } = prepared(place, true);
    expect(valueOf(await done).kind).toBe('ready');
    expect(exec.calls).toStrictEqual([]);
    expect(place.files.texts.get(`${RUN_DIR}/logs/prepare-1.log`)).toBe(
      '=== install skipped: the installed modules match the lockfile\n',
    );
    expect(await stampOf(place)).toBe(`${HEAD}\n`);
  });

  it('[IMAT-06] with no stamp the install runs, writes the stamp, and the next prepare runs none (valid)', async () => {
    const place = placeOf({ git: { gitFiles: {} } });
    const first = prepared(place, true);
    await first.done;
    expect(first.exec.calls).toHaveLength(1);
    const second = prepared(place, true);
    await second.done;
    expect(second.exec.calls).toStrictEqual([]);
  });

  it('[IMAT-07] an install that fails leaves an empty stamp, so the next prepare runs the install again (exceptional)', async () => {
    const place = placeOf({ git: { changed: ['pnpm-lock.yaml'] } });
    expect(valueOf(await prepared(place, true, 1).done).kind).toBe('failed');
    expect(await stampOf(place)).toBe('');
    const again = prepared(place, true);
    await again.done;
    expect(again.exec.calls).toHaveLength(1);
  });

  it('[IMAT-08] without the key every install runs, is marked as a prepare step and leaves the stamp as it is (invalid)', async () => {
    const place = placeOf();
    const { exec, done } = prepared(place, false);
    await done;
    expect(exec.calls).toMatchObject([{ prepares: true }]);
    expect(await stampOf(place)).toBe(`${OLD}\n`);
  });
});
