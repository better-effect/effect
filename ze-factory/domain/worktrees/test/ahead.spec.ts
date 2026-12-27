import { ok } from 'node:assert/strict';
import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { isRunID, serialLock } from '@better-effect/zf-model';
import type { WorktreeRecord } from '@better-effect/zf-model';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { valueOp } from '@better-effect/zf-model';
import { makeAhead } from '../src/ahead.ts';
import type { AheadMakeInput } from '../src/ahead.ts';
import { adoptAhead, dropAhead, scanAhead } from '../src/ahead-take.ts';
import { aheadMarkOf, aheadNoteText, isAheadMark, parseAheadNote } from '../src/ahead-text.ts';
import { isOwnedMark } from '../src/leftover-owner.ts';
import { HOOK_FILE } from '../src/prepare.ts';

const ROOT = '/main/.worktrees';
const PATH = `${ROOT}/red-12`;
const OWNER = 'octo/mbp/';
const MARK = aheadMarkOf('octo', 'mbp', Date.UTC(2026, 11, 23, 10, 0, 0));
const SLOT_RUN = 'octo/mbp/hd-worker-1@20261223T100000Z';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const REMOTE = 'c'.repeat(40);
const FOUR = 4;
const HOOKED = { [`${PATH}/${HOOK_FILE}`]: 'hook' };
const NOTE_FILE = `${PATH}::ahead-prepared`;

function inputOf(patch: Partial<AheadMakeInput> = {}): AheadMakeInput {
  return {
    mainClone: '/main',
    root: ROOT,
    state: 'red',
    issue: 12,
    branch: 'issue-12',
    pull: undefined,
    mark: MARK,
    instance: INSTANCE,
    nxCacheFolder: '.nx/cache',
    runDir: '/main/runs/ahead',
    signal: stopper().signal,
    times: { stepMs: {}, attempts: 1 },
    ...patch,
  };
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

function made(patch: Parameters<typeof fakeGit>[0] = {}, files = HOOKED, exec = scriptedExec()) {
  const git = fakeGit({ remote: { 'origin/main': MAIN }, ...patch });
  return {
    git,
    exec,
    files: { ...memoryFolder(files), list: () => valueOp([]) },
    lock: serialLock(),
  };
}

function noteOf(sha: string): string {
  return aheadNoteText({
    sha,
    state: 'red',
    issue: 12,
    branch: 'issue-12',
    at: '2026-12-23T10:00:00.000Z',
  });
}

function readyGit(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({
    remote: { 'origin/main': MAIN },
    worktrees: [{ path: PATH, head: MAIN, branch: 'issue-12' }],
    marks: { [PATH]: MARK },
    instances: { [PATH]: INSTANCE },
    heads: { [PATH]: MAIN },
    gitFiles: { [NOTE_FILE]: noteOf(MAIN) },
    ...patch,
  });
}

function adoptInput(record: WorktreeRecord[] = []) {
  return {
    path: PATH,
    name: 'red-12',
    branch: 'issue-12',
    mark: MARK,
    instance: INSTANCE,
    runId: SLOT_RUN,
    preparedSha: MAIN,
    record: (worktree: WorktreeRecord) => {
      record.push(worktree);
      return valueOp(undefined);
    },
  };
}

const TREE = { path: PATH, mark: MARK, instance: INSTANCE, branch: 'issue-12', sha: MAIN };

describe('ahead worktrees: unit tests generated from this BDD description: Given a fake git, a scripted exec and an ahead run id, When a worktree is made ahead for a red or green item, then adopted by a claim, dropped, or found again by a scan after a restart, Then the ahead mark is a run id with the ahead slot that no slot run id can be mistaken for, only a clean new-branch or branch add (rows 3, 4, 8 and 9) of a free name is made, a branch that changes a manifest file is never installed, a failed prepare removes the tree with no force, a stop leaves it, an adopted tree is verified before the claim run id is written, is fast-forwarded to the remote branch and caught up to origin/main, and tells whether it is still fresh, a drop removes a clean tree with no force and never deletes a branch, resets, cleans, stashes or prunes, and a scan returns only the trees of this owner and instance and never throws', () => {
  it('[ADAH-01] the ahead mark passes the run id, owner and ahead checks, and a slot run id is not an ahead mark (valid, invalid)', () => {
    expect(MARK).toBe('octo/mbp/ahead@20261223T100000Z');
    expect(isRunID(MARK)).toBe(true);
    expect(isOwnedMark(OWNER, MARK)).toBe(true);
    expect(isAheadMark(MARK)).toBe(true);
    expect(isAheadMark(SLOT_RUN)).toBe(false);
    expect(isAheadMark(undefined)).toBe(false);
    expect(isAheadMark('octo/mbp/ahead@20261223')).toBe(false);
  });

  it('[ADAH-02] the note keeps sha, state, issue, branch and time, and a note that is short, unknown or negative is not read (valid, invalid, exceptional)', () => {
    const note = parseAheadNote(noteOf(MAIN));
    expect(note).toStrictEqual({
      sha: MAIN,
      state: 'red',
      issue: 12,
      branch: 'issue-12',
      at: '2026-12-23T10:00:00.000Z',
    });
    expect(parseAheadNote(undefined)).toBeUndefined();
    expect(parseAheadNote(`${MAIN}\nred\n12\n`)).toBeUndefined();
    expect(parseAheadNote(`${MAIN}\nplan\n12\nissue-12\nnow\n`)).toBeUndefined();
    expect(parseAheadNote(`${MAIN}\nred\n-3\nissue-12\nnow\n`)).toBeUndefined();
    expect(parseAheadNote(`${MAIN}\nred\nx\nissue-12\nnow\n`)).toBeUndefined();
  });

  it('[ADAH-03] row 3 with no local branch and no remote branch adds a new branch, marks it with the ahead mark and the instance, prepares it and writes the note with the head sha (valid)', async () => {
    const { git, exec, files, lock } = made();
    const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
    expect(out).toMatchObject({
      kind: 'ready',
      path: PATH,
      name: 'red-12',
      sha: MAIN,
      room: { sha: MAIN, projects: [], steps: {} },
    });
    const add = git.calls.find((call) => call.method === 'addWorktree');
    expect(add?.args).toStrictEqual([
      { kind: 'new-branch', path: PATH, branch: 'issue-12', base: 'origin/main' },
    ]);
    expect(git.calls.find((call) => call.method === 'markWorktree')?.args).toStrictEqual([
      PATH,
      MARK,
      INSTANCE,
    ]);
    expect(exec.calls).toHaveLength(FOUR);
    const write = git.calls.find((call) => call.method === 'writeGitFile');
    expect(write?.args[1]).toBe('ahead-prepared');
    expect(
      parseAheadNote(typeof write?.args[2] === 'string' ? write.args[2] : undefined)?.sha,
    ).toBe(MAIN);
  });

  it('[ADAH-04] row 8 with a local branch of no own commit and a remote branch fast-forwards to it, catches up to origin/main, finds no manifest change and is ready (valid)', async () => {
    const { git, exec, files, lock } = made({
      remote: { 'origin/main': MAIN, 'issue-12': REMOTE, 'origin/issue-12': REMOTE },
      branches: { 'issue-12': { sha: MAIN, ownCommits: 0, checkedOutAt: undefined } },
    });
    const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
    expect(out.kind).toBe('ready');
    const manifest = git.calls.find((call) => call.method === 'changedFiles');
    expect(manifest?.args[0]).toBe('origin/main');
    expect(manifest?.args[1]).toBe('origin/issue-12');
    const merges = git.calls.filter((call) => call.method === 'merge').map((call) => call.args[1]);
    expect(merges).toStrictEqual(['origin/issue-12', 'origin/main']);
  });

  it('[ADAH-22] a diverged branch gets no merge commit ahead of the claim; the adoption makes and names it, and an adoption that holds the head does not (valid, invalid)', async () => {
    const { git, exec, files, lock } = made({
      remote: { 'origin/main': MAIN, 'issue-12': REMOTE, 'origin/issue-12': REMOTE },
      merge: 'conflict',
      commits: 2,
    });
    await run(makeAhead({ git, lock, files, exec }, inputOf()));
    expect(git.calls.some((call) => call.method === 'mergedCommit')).toBe(false);
    for (const holdHead of [false, true]) {
      const ready = readyGit({ commits: 2 });
      ready.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
      const out = valueOf(
        await run(adoptAhead(ready, serialLock(), { ...adoptInput(), holdHead })),
      );
      expect(out.kind === 'made' && out.made.mergedMain !== undefined).toBe(!holdHead);
    }
  });

  it('[ADAH-05] a taken red-12 or red-12-2 gives skipped with no add and no exec call, and a name of another issue does not block it (invalid, valid)', async () => {
    for (const name of ['red-12', 'red-12-2']) {
      const { git, exec, files, lock } = made({
        worktrees: [{ path: `${ROOT}/${name}`, head: MAIN, branch: undefined }],
      });
      const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
      expect(out).toStrictEqual({ kind: 'skipped', why: 'a worktree of the item exists' });
      expect(methods(git)).not.toContain('addWorktree');
      expect(exec.calls).toHaveLength(0);
    }
    const other = made({ worktrees: [{ path: `${ROOT}/red-120`, head: MAIN, branch: undefined }] });
    const out = valueOf(await run(makeAhead(other, inputOf())));
    expect(out.kind).toBe('ready');
  });

  it('[ADAH-06] rows 5, 6 and 7 (the branch is checked out elsewhere or has own commits) give skipped with no add (invalid)', async () => {
    const cases = [
      { checkedOutAt: '/elsewhere', ownCommits: 0, remote: false },
      { checkedOutAt: undefined, ownCommits: 2, remote: true },
      { checkedOutAt: undefined, ownCommits: 2, remote: false },
    ];
    for (const one of cases) {
      const { git, exec, files, lock } = made({
        remote: one.remote ? { 'origin/main': MAIN, 'issue-12': REMOTE } : { 'origin/main': MAIN },
        branches: {
          'issue-12': { sha: MAIN, ownCommits: one.ownCommits, checkedOutAt: one.checkedOutAt },
        },
      });
      const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
      expect(out.kind).toBe('skipped');
      expect(methods(git)).not.toContain('addWorktree');
      expect(exec.calls).toHaveLength(0);
    }
  });

  it('[ADAH-07] a branch that changes a manifest file, and a manifest comparison that fails, give skipped with no add and no exec call (invalid, exceptional)', async () => {
    const seed = {
      remote: { 'origin/main': MAIN, 'issue-12': REMOTE },
      branches: { 'issue-12': { sha: MAIN, ownCommits: 0, checkedOutAt: undefined } },
    };
    const changed = made({ ...seed, changed: ['pnpm-lock.yaml'] });
    const first = valueOf(await run(makeAhead(changed, inputOf())));
    expect(first.kind).toBe('skipped');
    expect(JSON.stringify(first)).toContain('pnpm-lock.yaml');
    const broken = made(seed);
    broken.git.failNext('changedFiles', 'bad revision');
    const second = valueOf(await run(makeAhead(broken, inputOf())));
    expect(second.kind).toBe('skipped');
    for (const rig of [changed, broken]) {
      expect(methods(rig.git)).not.toContain('addWorktree');
      expect(rig.exec.calls).toHaveLength(0);
    }
  });

  it('[ADAH-08] a failed prepare removes the tree once with no force and gives failed with removed true (exceptional)', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1] });
    const { git, files, lock } = made({}, HOOKED, exec);
    const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
    expect(out.kind).toBe('failed');
    ok(out.kind === 'failed');
    expect(out.removed).toBe(true);
    const removals = git.calls.filter((call) => call.method === 'removeWorktree');
    expect(removals.map((call) => call.args)).toStrictEqual([[PATH, false]]);
  });

  it('[ADAH-09] a stop flag during the prepare gives stopped with no removal (exceptional)', async () => {
    const stop = stopper();
    const exec = scriptedExec(
      {},
      {
        onCall: () => {
          stop.abort();
        },
      },
    );
    const { git, files, lock } = made({}, HOOKED, exec);
    const out = valueOf(
      await run(makeAhead({ git, lock, files, exec }, inputOf({ signal: stop.signal }))),
    );
    expect(out).toStrictEqual({ kind: 'stopped', path: PATH });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADAH-10] a failed add gives failed with no exec call and no removal (exceptional)', async () => {
    const { git, exec, files, lock } = made();
    git.failNext('addWorktree', 'fatal: cannot add');
    const out = valueOf(await run(makeAhead({ git, lock, files, exec }, inputOf())));
    expect(out).toStrictEqual({ kind: 'failed', why: 'fatal: cannot add', removed: true });
    expect(exec.calls).toHaveLength(0);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADAH-11] a plan that needs no worktree, and a facts read that fails, give skipped (invalid, exceptional)', async () => {
    const none = made();
    const planned = valueOf(await run(makeAhead(none, inputOf({ state: 'plan' }))));
    expect(planned.kind).toBe('skipped');
    const broken = made();
    broken.git.failNext('localBranch', 'cannot read branch');
    const out = valueOf(await run(makeAhead(broken, inputOf())));
    expect(out).toStrictEqual({ kind: 'skipped', why: 'cannot read branch' });
    expect(methods(broken.git)).not.toContain('addWorktree');
  });

  it('[ADAH-12] adopting a tree whose head is the note sha marks it with the claim run id, records it once as made by this run and is fresh (valid)', async () => {
    const git = readyGit();
    const records: WorktreeRecord[] = [];
    const out = valueOf(await run(adoptAhead(git, serialLock(), adoptInput(records))));
    expect(out.kind).toBe('made');
    ok(out.kind === 'made');
    expect(out.fresh).toBe(true);
    expect(out.made.record.madeByThisRun).toBe(true);
    expect(git.calls.find((call) => call.method === 'markWorktree')?.args).toStrictEqual([
      PATH,
      SLOT_RUN,
      INSTANCE,
    ]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ path: PATH, branch: 'issue-12', detached: false });
  });

  it('[ADAH-13] adopting after the head moved to a newer origin/main gives a tree that is not fresh (valid)', async () => {
    const git = readyGit({ heads: { [PATH]: MOVED } });
    const out = valueOf(await run(adoptAhead(git, serialLock(), adoptInput())));
    expect(out.kind).toBe('made');
    ok(out.kind === 'made');
    expect(out.fresh).toBe(false);
  });

  it('[ADAH-14] adopting gives none and writes no mark when the mark changed, the instance differs, a process works inside, an operation runs, the status is dirty or the branch differs (invalid)', async () => {
    const cases = [
      readyGit({ marks: { [PATH]: SLOT_RUN } }),
      readyGit({ instances: { [PATH]: 'inst-b' } }),
      readyGit({ processes: { [PATH]: [{ pid: 7, command: 'pnpm test' }] } }),
      readyGit({ operations: { [PATH]: 'rebase' } }),
      readyGit({ statuses: { [PATH]: [' M src/a.ts'] } }),
      readyGit({ worktrees: [{ path: PATH, head: MAIN, branch: 'issue-99' }] }),
    ];
    for (const git of cases) {
      const out = valueOf(await run(adoptAhead(git, serialLock(), adoptInput())));
      expect(out.kind).toBe('none');
      expect(methods(git)).not.toContain('markWorktree');
    }
  });

  it('[ADAH-15] a build daemon of the tree does not stop the adoption (valid)', async () => {
    const daemon = `node ${PATH}/node_modules/nx/src/daemon/server/start.js`;
    const git = readyGit({ processes: { [PATH]: [{ pid: 7, command: daemon }] } });
    const out = valueOf(await run(adoptAhead(git, serialLock(), adoptInput())));
    expect(out.kind).toBe('made');
  });

  it('[ADAH-16] an adoption whose fast-forward to the remote branch conflicts after the mark gives failed with the record, and a failed git read gives none (exceptional)', async () => {
    const git = readyGit({
      remote: { 'origin/main': MAIN, 'issue-12': REMOTE },
      merge: 'conflict',
    });
    const records: WorktreeRecord[] = [];
    const out = valueOf(await run(adoptAhead(git, serialLock(), adoptInput(records))));
    expect(out.kind).toBe('failed');
    ok(out.kind === 'failed');
    expect(out.record.path).toBe(PATH);
    expect(records).toHaveLength(1);
    const unread = readyGit();
    unread.failNext('readWorktreeMark', 'cannot read');
    const none = valueOf(await run(adoptAhead(unread, serialLock(), adoptInput())));
    expect(none.kind).toBe('none');
    expect(methods(unread)).not.toContain('markWorktree');
  });

  it('[ADAH-17] dropping a clean ahead tree removes it with no force, and the git log holds no branch delete, reset, clean, stash or prune (valid)', async () => {
    const git = readyGit();
    const out = valueOf(await run(dropAhead(git, serialLock(), TREE)));
    expect(out).toStrictEqual({ kind: 'removed' });
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((c) => c.args),
    ).toStrictEqual([[PATH, false]]);
    const forbidden = ['restorePaths', 'removePaths', 'standOn', 'pushSha', 'applyPatch'];
    expect(methods(git).filter((method) => forbidden.includes(method))).toStrictEqual([]);
  });

  it('[ADAH-18] dropping keeps the tree and names a reason for another mark, a moved head, a dirty status or a busy tree (invalid)', async () => {
    const cases = [
      readyGit({ marks: { [PATH]: SLOT_RUN } }),
      readyGit({ heads: { [PATH]: MOVED } }),
      readyGit({ statuses: { [PATH]: ['?? note.txt'] } }),
      readyGit({ processes: { [PATH]: [{ pid: 7, command: 'vim a.ts' }] } }),
    ];
    for (const git of cases) {
      const out = valueOf(await run(dropAhead(git, serialLock(), TREE)));
      expect(out.kind).toBe('kept');
      expect(methods(git)).not.toContain('removeWorktree');
    }
  });

  it('[ADAH-19] a removal that git refuses keeps the tree with the reason (exceptional)', async () => {
    const git = readyGit();
    git.failNext('removeWorktree', 'contains modified or untracked files');
    const out = valueOf(await run(dropAhead(git, serialLock(), TREE)));
    expect(out).toStrictEqual({
      kind: 'kept',
      reason: 'it was not removed: contains modified or untracked files',
    });
  });

  it('[ADAH-20] a scan returns the ahead trees of this owner and instance with their note, with no note as undefined, and skips slot marks, other instances and other folders (valid, invalid)', async () => {
    const second = `${ROOT}/green-7`;
    const third = `${ROOT}/red-9`;
    const fourth = `${ROOT}/red-8`;
    const git = fakeGit({
      worktrees: [
        { path: PATH, head: MAIN, branch: 'issue-12' },
        { path: second, head: MAIN, branch: 'issue-7' },
        { path: third, head: MAIN, branch: 'issue-9' },
        { path: fourth, head: MAIN, branch: 'issue-8' },
        { path: '/elsewhere/red-5', head: MAIN, branch: 'issue-5' },
        { path: `${ROOT}/notes`, head: MAIN, branch: undefined },
      ],
      marks: {
        [PATH]: MARK,
        [second]: MARK,
        [third]: SLOT_RUN,
        [fourth]: MARK,
        '/elsewhere/red-5': MARK,
        [`${ROOT}/notes`]: MARK,
      },
      instances: {
        [PATH]: INSTANCE,
        [second]: INSTANCE,
        [third]: INSTANCE,
        [fourth]: 'inst-b',
        '/elsewhere/red-5': INSTANCE,
        [`${ROOT}/notes`]: INSTANCE,
      },
      gitFiles: { [NOTE_FILE]: noteOf(MAIN) },
    });
    const found = valueOf(
      await run(scanAhead(git, { root: ROOT, owner: OWNER, instance: INSTANCE })),
    );
    expect(found.map((one) => [one.name, one.note?.sha])).toStrictEqual([
      ['red-12', MAIN],
      ['green-7', undefined],
    ]);
  });

  it('[ADAH-21] a scan where the mark cannot be read skips the tree and does not throw, and a scan with no worktree list gives none (exceptional)', async () => {
    const git = readyGit();
    git.failNext('readWorktreeMark', 'cannot read');
    const skipped = valueOf(
      await run(scanAhead(git, { root: ROOT, owner: OWNER, instance: INSTANCE })),
    );
    expect(skipped).toStrictEqual([]);
    const listing = readyGit();
    listing.failNext('worktrees', 'cannot list');
    const none = valueOf(
      await run(scanAhead(listing, { root: ROOT, owner: OWNER, instance: INSTANCE })),
    );
    expect(none).toStrictEqual([]);
  });
});
