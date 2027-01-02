import { basename, dirname, join } from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type {
  CommitFacts,
  GitPort,
  MergeMode,
  ShaPush,
  WorktreeEntry,
} from '@better-effect/zf-ports';
import { bench } from './fake-bench.ts';
import type { Call } from './fake-bench.ts';
import {
  FAKE_SHA,
  FAKE_TREE,
  FAKE_KEPT,
  FAKE_SNAPSHOT,
  branchOfRef,
  REF_PATTERN,
  listKey,
  SHA_FORM,
  refused,
  moveKeyed,
  refInvalid,
  gitRefs,
} from './fake-git-seed.ts';
import type { GitSeed } from './fake-git-seed.ts';

export { FAKE_SHA, FAKE_TREE, FAKE_KEPT, FAKE_SNAPSHOT };
export type { GitSeed };

export const RAW_OLD_SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const RAW_NEW_SHA = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

export function rawLine(input: {
  readonly path: string;
  readonly status?: string;
  readonly oldMode?: string;
  readonly newMode?: string;
  readonly oldSha?: string;
  readonly newSha?: string;
}): string {
  const head = [
    `:${input.oldMode ?? '100644'}`,
    input.newMode ?? '100644',
    input.oldSha ?? RAW_OLD_SHA,
    input.newSha ?? RAW_NEW_SHA,
    input.status ?? 'M',
  ].join(' ');
  return `${head}\0${input.path}\0`;
}

export interface FakeGit extends GitPort {
  readonly calls: readonly Call<keyof GitPort>[];
  readonly shaPushes: readonly ShaPush[];
  failNext: (method: keyof GitPort, stderr: string, message?: string) => void;
}

export function fakeGit(seed: GitSeed = {}): FakeGit {
  const b = bench<keyof GitPort, GitError>();
  const shaPushes: ShaPush[] = [];
  const remote = new Map<string, string>(Object.entries(seed.remote ?? {}));
  const marks = new Map<string, string>(Object.entries(seed.marks ?? {}));
  const instances = new Map<string, string>(Object.entries(seed.instances ?? {}));
  let head = seed.head ?? FAKE_SHA;
  let snapshot: CommitFacts | undefined;
  let trees: readonly WorktreeEntry[] = seed.worktrees ?? [];
  const inv = b.invoke;
  let strayReads = 0;
  let keptCommits = 0;
  const diffReads = { cached: 0, working: 0 };
  const diffText = (
    seeded: string | readonly string[] | undefined,
    key: 'cached' | 'working',
  ): string => {
    const list = typeof seeded === 'string' || seeded === undefined ? [seeded ?? ''] : seeded;
    const text = list[Math.min(diffReads[key], list.length - 1)] ?? '';
    diffReads[key] += 1;
    return text;
  };
  const done = ok(undefined);
  const gitFiles = new Map<string, string>(Object.entries(seed.gitFiles ?? {}));
  const { shaOf, treeFor, unknownSha } = gitRefs(seed, remote, () => head);
  const mergeOf = (): OpResult<'merged' | 'conflict', GitError> => ok(seed.merge ?? 'merged');
  return {
    calls: b.calls,
    shaPushes,
    failNext: (method, stderr, message) => {
      b.failNext(
        method,
        new GitError({ message: message ?? `fake ${method} failed`, args: [], stderr }),
      );
    },
    commonDir: (cwd) => inv('commonDir', [cwd], () => ok(seed.commonDir ?? '/fake/main/.git')),
    fetch: (refspec) => inv('fetch', refspec === undefined ? [] : [refspec], () => done),
    status: (cwd) => inv('status', [cwd], () => ok(seed.statuses?.[cwd] ?? seed.status ?? [])),
    strayStatus: (cwd) =>
      inv('strayStatus', [cwd], () => {
        const list = seed.strayStatuses ?? [];
        const text = list[Math.min(strayReads, list.length - 1)] ?? '';
        strayReads += 1;
        return ok(text);
      }),
    ignoredIn: (cwd, paths, folded = false) =>
      inv('ignoredIn', [cwd, paths, folded], () =>
        ok(
          (seed.ignoredFiles ?? []).filter((each) =>
            paths.some((spec) => each === spec || each.startsWith(`${spec}/`)),
          ),
        ),
      ),
    diffCached: (cwd, paths = []) =>
      inv('diffCached', [cwd, paths], () => ok(diffText(seed.diffCached, 'cached'))),
    diffWorking: (cwd, paths = []) =>
      inv('diffWorking', [cwd, paths], () => ok(diffText(seed.diffWorking, 'working'))),
    operationIn: (cwd) =>
      inv('operationIn', [cwd], () => ok(seed.operations?.[cwd] ?? seed.operation)),
    adminDirs: () =>
      inv('adminDirs', [], () =>
        ok(
          new Map(
            Object.entries(seed.admins ?? {}).flatMap(([folder, admin]) =>
              admin === null ? [] : [[folder, admin] as const],
            ),
          ),
        ),
      ),
    adminDir: (folder) =>
      inv('adminDir', [folder], () => {
        const seeded = seed.admins?.[folder];
        const common = seed.commonDir ?? '/fake/main/.git';
        return ok(
          seeded === null ? undefined : (seeded ?? join(common, 'worktrees', basename(folder))),
        );
      }),
    stageCopy: (cwd) => inv('stageCopy', [cwd], () => ok(`/fake-stage${cwd}/index`)),
    dropStage: (index) => inv('dropStage', [index], () => done),
    diffCachedRaw: (cwd, index) =>
      inv('diffCachedRaw', index === undefined ? [cwd] : [cwd, index], () =>
        ok(
          index === undefined
            ? (seed.rawReal ?? '')
            : (seed.rawCached ?? rawLine({ path: 'x.txt' })),
        ),
      ),
    indexEntries: (cwd, index) =>
      inv('indexEntries', index === undefined ? [cwd] : [cwd, index], () => ok(seed.entries ?? '')),
    indexTags: (cwd) => inv('indexTags', [cwd], () => ok(seed.tags ?? '')),
    hashFiles: (cwd, files) =>
      inv('hashFiles', [cwd, files], () =>
        ok(files.map((file) => seed.hashes?.[file] ?? RAW_NEW_SHA)),
      ),
    nestedGitPaths: (cwd) => inv('nestedGitPaths', [cwd], () => ok(seed.nested?.[cwd] ?? [])),
    checkAttributes: (cwd, paths, source) =>
      inv('checkAttributes', [cwd, paths, source ?? null], () =>
        ok(seed.attributes?.[`${cwd}|${source ?? 'tree'}`] ?? seed.attributes?.[cwd] ?? ''),
      ),
    configValue: (cwd, key) => inv('configValue', [cwd, key], () => ok(seed.config?.[key])),
    writePatch: (cwd, index) =>
      inv('writePatch', [cwd, index], () => ok(`${dirname(index)}/patch`)),
    placePatch: (from, to) => inv('placePatch', [from, to], () => ok(`token:${to}`)),
    dropPatch: (file, token) => inv('dropPatch', [file, token], () => done),
    checkPatchApplied: (cwd, file, index) =>
      inv('checkPatchApplied', [cwd, file, index], () => done),
    readGitFile: (cwd, name) =>
      inv('readGitFile', [cwd, name], () => ok(gitFiles.get(`${cwd}::${name}`))),
    writeGitFile: (cwd, name, text) =>
      inv('writeGitFile', [cwd, name, text], () => {
        gitFiles.set(`${cwd}::${name}`, text);
        return done;
      }),
    restorePaths: (cwd, paths) => inv('restorePaths', [cwd, paths], () => done),
    applyPatch: (cwd, patch, reverse, whitespace) =>
      inv(
        'applyPatch',
        [
          cwd,
          patch,
          ...(reverse === true || whitespace !== undefined ? [reverse === true] : []),
          ...(whitespace === undefined ? [] : [whitespace]),
        ],
        () => done,
      ),
    commitStaged: (cwd, message) => inv('commitStaged', [cwd, message], () => done),
    changedPaths: (cwd) =>
      inv('changedPaths', [cwd], () =>
        ok(
          seed.changedPaths?.[cwd] ??
            (seed.statuses?.[cwd] ?? seed.status ?? []).map((line) => ({
              path: line.slice(3),
              regular: true,
            })),
        ),
      ),
    stagedPaths: (cwd) => inv('stagedPaths', [cwd], () => ok(seed.stagedPaths ?? [])),
    stagePaths: (cwd, paths) => inv('stagePaths', [cwd, paths], () => done),
    restoreUnstaged: (cwd, paths) => inv('restoreUnstaged', [cwd, paths], () => done),
    removePaths: (cwd, paths) => inv('removePaths', [cwd, paths], () => done),
    ignored: (cwd) => inv('ignored', [cwd], () => ok(seed.ignored?.[cwd] ?? [])),
    head: (cwd) => inv('head', [cwd], () => ok(seed.heads?.[cwd] ?? head)),
    checkoutDetached: (cwd, sha) =>
      inv('checkoutDetached', [cwd, sha], () => {
        if (!SHA_FORM.test(sha) || !trees.some((tree) => tree.path === cwd)) {
          return refused('checkout refused', [cwd, sha]);
        }
        trees = trees.map((tree) =>
          tree.path === cwd ? { path: tree.path, head: sha, branch: undefined } : tree,
        );
        return done;
      }),
    checkoutBranch: (cwd, branch, base) =>
      inv('checkoutBranch', base === undefined ? [cwd, branch] : [cwd, branch, base], () => {
        const taken = trees.some((tree) => tree.path !== cwd && tree.branch === branch);
        if (taken || refInvalid(branch) || !trees.some((tree) => tree.path === cwd)) {
          return refused('switch refused', [cwd, branch]);
        }
        const at =
          base === undefined
            ? treeFor({ kind: 'branch', path: cwd, branch })
            : treeFor({ kind: 'new-branch', path: cwd, branch, base });
        trees = trees.map((tree) => (tree.path === cwd ? at : tree));
        return done;
      }),
    standOn: (ref) =>
      inv('standOn', [ref], () => {
        head = shaOf(ref) ?? head;
        return ok(head);
      }),
    revParse: (ref, cwd) =>
      inv('revParse', cwd === undefined ? [ref] : [ref, cwd], () => ok(shaOf(ref))),
    mergeBase: (cwd, ref) =>
      inv('mergeBase', [cwd, ref], () => {
        const fork = seed.mergeBases?.[`${cwd}|${ref}`] ?? shaOf(ref);
        return fork === undefined ? refused('unknown revision', [ref]) : ok(fork);
      }),
    archiveSnapshot: (revision, target) => inv('archiveSnapshot', [revision, target], () => ok('')),
    showFile: (ref, path) => inv('showFile', [ref, path], () => ok(seed.files?.[`${ref}:${path}`])),
    changedFiles: (from, to, paths) =>
      inv('changedFiles', [from, to, paths], () =>
        unknownSha(from) || unknownSha(to)
          ? refused('unknown revision', [from, to])
          : ok(seed.changedBy?.[`${from}..${to}`] ?? seed.changed ?? []),
      ),
    diff: (cwd, range, namesOnly) =>
      inv('diff', [cwd, range, namesOnly], () => ok(seed.diff ?? '')),
    remoteHead: (branch) => inv('remoteHead', [branch], () => ok(remote.get(branch))),
    remoteRefs: (pattern) =>
      inv('remoteRefs', [pattern], () => {
        if (!REF_PATTERN.test(pattern)) {
          return refused(`remote-refs-pattern-refused: ${pattern}`, []);
        }
        const wanted = new RegExp(`^${pattern.replaceAll('.', '\\.').replaceAll('*', '.*')}$`, 'u');
        return ok(
          [...remote.keys()]
            .map((branch) => `refs/heads/${branch}`)
            .filter((ref) => wanted.test(ref))
            .toSorted(),
        );
      }),
    createRemoteRef: ({ ref, sha }) =>
      inv('createRemoteRef', [{ ref, sha }], () => {
        const branch = branchOfRef(ref);
        if (branch === undefined || !SHA_FORM.test(sha)) {
          return refused('claim-ref-input-invalid', [ref]);
        }
        if (remote.has(branch)) return ok('exists');
        remote.set(branch, sha);
        return ok('created');
      }),
    deleteRemoteRef: ({ ref, sha }) =>
      inv('deleteRemoteRef', [{ ref, sha: sha ?? null }], () => {
        const branch = branchOfRef(ref);
        if (branch === undefined) return refused('claim-ref-input-invalid', [ref]);
        const found = remote.get(branch);
        if (found === undefined) return ok('gone');
        if (sha !== undefined && sha !== found) return ok('moved');
        remote.delete(branch);
        return ok('deleted');
      }),
    localBranch: (branch) => inv('localBranch', [branch], () => ok(seed.branches?.[branch])),
    worktrees: () => inv('worktrees', [], () => ok(trees)),
    addWorktree: (input) =>
      inv('addWorktree', [{ ...input }], () => {
        if (trees.some((tree) => tree.path === input.path)) {
          return err(
            new GitError({
              message: 'worktree path taken',
              args: [input.path],
              stderr: `${input.path} already exists`,
            }),
          );
        }
        trees = [...trees, treeFor(input)];
        return done;
      }),
    markWorktree: (path, runID, instance) =>
      inv('markWorktree', [path, runID, instance], () => {
        marks.set(path, runID);
        instances.set(path, instance);
        return done;
      }),
    readWorktreeMark: (path) => inv('readWorktreeMark', [path], () => ok(marks.get(path))),
    readWorktreeInstance: (path) =>
      inv('readWorktreeInstance', [path], () => ok(instances.get(path))),
    workedFolders: () =>
      inv('workedFolders', [], () => ok((path) => (seed.processes?.[path] ?? []).length > 0)),
    processesIn: (path) => inv('processesIn', [path], () => ok(seed.processes?.[path] ?? [])),
    removeWorktree: (path, force) =>
      inv('removeWorktree', [path, force], () => {
        trees = trees.filter((tree) => tree.path !== path);
        marks.delete(path);
        instances.delete(path);
        for (const key of gitFiles.keys()) if (key.startsWith(`${path}::`)) gitFiles.delete(key);
        return done;
      }),
    moveWorktree: (from, to) =>
      inv('moveWorktree', [from, to], () => {
        if (!trees.some((tree) => tree.path === from) || trees.some((tree) => tree.path === to)) {
          return refused('worktree move refused', [from, to]);
        }
        trees = trees.map((tree) => (tree.path === from ? { ...tree, path: to } : tree));
        moveKeyed(marks, from, to);
        moveKeyed(instances, from, to);
        const moving = [...gitFiles].filter(([key]) => key.startsWith(`${from}::`));
        for (const [key, text] of moving) {
          gitFiles.delete(key);
          gitFiles.set(`${to}${key.slice(from.length)}`, text);
        }
        return done;
      }),
    merge: (cwd, ref, mode: MergeMode) => inv('merge', [cwd, ref, mode], mergeOf),
    countCommits: (cwd, range) =>
      inv('countCommits', [cwd, range], () =>
        ok(seed.ranges?.[`${cwd} ${range}`] ?? seed.commits ?? 0),
      ),
    log: (cwd, range) => inv('log', [cwd, range], () => ok(seed.logs?.[cwd] ?? [])),
    ownCommits: (cwd, base) => inv('ownCommits', [cwd, base], () => ok(seed.own ?? [])),
    configFindings: (cwd) =>
      inv('configFindings', [cwd], () => ok(seed.configFindings?.[cwd] ?? [])),
    pushSha: (push) =>
      inv('pushSha', [{ ...push }], () => {
        shaPushes.push({ ...push });
        remote.set(push.branch, push.sha);
        return done;
      }),
    parentsOf: (cwd, sha) =>
      inv('parentsOf', [cwd, sha], () => {
        const found = refInvalid(sha) ? undefined : seed.parents?.[sha];
        return found === undefined ? refused('unknown commit', [sha]) : ok(found);
      }),
    mergeCheck: (ours, theirs) =>
      inv('mergeCheck', [ours, theirs], () =>
        [ours, theirs].some(refInvalid)
          ? refused('ref-invalid', [ours, theirs])
          : ok(seed.mergeChecks?.[`${ours}|${theirs}`] ?? { kind: 'clean', tree: FAKE_TREE }),
      ),
    snapshotCommit: (cwd, message) =>
      inv('snapshotCommit', [cwd, message], () => {
        const made = { sha: FAKE_SNAPSHOT, tree: FAKE_TREE, parents: [FAKE_SHA], message };
        snapshot = seed.snapshot ?? made;
        return ok(snapshot);
      }),
    commitFacts: (cwd, sha) =>
      inv('commitFacts', [cwd, sha], () =>
        ok(
          seed.commitFacts?.[sha] ?? {
            sha,
            tree: snapshot?.tree ?? FAKE_TREE,
            parents: snapshot?.parents ?? [FAKE_SHA],
            message: snapshot?.message ?? '',
          },
        ),
      ),
    treeCommit: (ask) =>
      inv('treeCommit', [{ ...ask }], () =>
        ok(seed.treeCommit ?? { kind: 'made', sha: FAKE_SHA, ours: FAKE_SHA, theirs: undefined }),
      ),
    keptCommit: (ask) =>
      inv('keptCommit', [{ ...ask, files: ask.files.map((file) => ({ ...file })) }], () => {
        const list = seed.kept ?? [FAKE_KEPT];
        const sha = list[Math.min(keptCommits, list.length - 1)] ?? FAKE_KEPT;
        keptCommits += 1;
        return ok(sha);
      }),
    mergedCommit: (ours, theirs, message) =>
      inv('mergedCommit', [ours, theirs, message], () =>
        ok(seed.mergedCommits?.[`${ours}|${theirs}`] ?? { sha: FAKE_SHA, conflicts: [] }),
      ),
    maintain: () => inv('maintain', [], () => done),
    testHistory: (sha, since) =>
      inv('testHistory', [sha, since], () => ok({ patch: '', lines: '' })),
    removeMergedBranches: (ask) =>
      inv('removeMergedBranches', [{ ...ask }], () => ok(seed.mergedBranches ?? [])),
    branchCount: (pattern, mergedInto) =>
      inv('branchCount', [pattern, mergedInto], () =>
        ok(seed.branchCounts?.[`${pattern}|${mergedInto}`] ?? { all: 0, merged: 0 }),
      ),
    listCommits: (cwd, range) =>
      inv('listCommits', [cwd, { ...range }], () =>
        [range.include, ...range.exclude].some(refInvalid)
          ? refused('ref-invalid', [range.include])
          : ok(seed.commitLists?.[listKey(cwd, range)] ?? []),
      ),
  };
}
