import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { operationReason } from './operation.ts';
import {
  filterReason,
  hiddenReason,
  nestedGitReason,
  stagedEntries,
  stagedOnlyReason,
  untrustedReason,
} from './scratch-keep.ts';
import type { Staged } from './scratch-keep.ts';

export type ScratchSaved =
  | { readonly kind: 'removed'; readonly patch: string; readonly base: string }
  | { readonly kind: 'kept'; readonly reason: string };

export interface PatchSink {
  readonly fileOf: (name: string) => Op<string | undefined>;
  readonly seal: (input: { readonly file: string; readonly base: string }) => Op<boolean>;
}

export interface ScratchSaveInput {
  readonly path: string;
  readonly name: string;
  readonly lock: SerialLock | undefined;
  readonly sink: PatchSink;
}

function locked<A>(lock: SerialLock | undefined, work: Op<A>): Op<A> {
  return lock === undefined ? work : lock.run(work);
}

function kept(reason: string): ScratchSaved {
  return { kind: 'kept', reason };
}

function checkedStage(git: GitPort, staged: Staged): Op<string | undefined> {
  return op('scratch-checked-stage')(async (ctx) => {
    const entries = await ctx.use(stagedEntries(git, staged));
    if (typeof entries === 'string') return entries;
    for (const check of [
      nestedGitReason(git, staged.path),
      stagedOnlyReason(git, staged, entries),
      filterReason(git, staged, entries),
    ]) {
      const why = await ctx.use(check);
      if (why !== undefined) return why;
    }
    return undefined;
  });
}

function writtenOf(git: GitPort, input: ScratchSaveInput, staged: Staged): Op<ScratchSaved> {
  const { path } = input;
  return op('scratch-written')(async (ctx) => {
    const base = await ctx.use(attemptGit(git.head(path)));
    if (!base.ok) return kept(`the head of ${path} cannot be read: ${base.detail}`);
    const file = await ctx.use(input.sink.fileOf(input.name));
    if (file === undefined) return kept(`no place for the patch of ${path} is known`);
    const written = await ctx.use(attemptGit(git.writePatch(path, file, staged.index)));
    if (!written.ok) return kept(`the patch of ${path} cannot be written: ${written.detail}`);
    const checked = await ctx.use(attemptGit(git.checkPatchApplied(path, file, staged.index)));
    if (!checked.ok) return kept(`the patch ${file} does not match ${path}: ${checked.detail}`);
    const sealed = await ctx.use(input.sink.seal({ file, base: base.value }));
    return sealed
      ? { kind: 'removed', patch: file, base: base.value }
      : kept(`the patch of ${path} was not saved or not read back`);
  });
}

function stagedSave(git: GitPort, input: ScratchSaveInput): Op<ScratchSaved> {
  const { path } = input;
  return op('scratch-staged-save')(async (ctx) => {
    const index = await ctx.use(attemptGit(git.stageCopy(path)));
    if (!index.ok) return kept(`the changes of ${path} cannot be staged: ${index.detail}`);
    const staged = { path, index: index.value };
    const why = await ctx.use(checkedStage(git, staged));
    const saved = why === undefined ? await ctx.use(writtenOf(git, input, staged)) : kept(why);
    await ctx.use(attemptGit(git.dropStage(index.value)));
    return saved;
  });
}

export function saveThenRemoveScratch(git: GitPort, input: ScratchSaveInput): Op<ScratchSaved> {
  const { path } = input;
  return op('save-then-remove-scratch')(async (ctx) => {
    const busy = await ctx.use(operationReason(git, path));
    if (busy !== undefined) return kept(busy);
    for (const check of [untrustedReason(git, path), hiddenReason(git, path)]) {
      const why = await ctx.use(check);
      if (why !== undefined) return kept(why);
    }
    const saved = await ctx.use(stagedSave(git, input));
    if (saved.kind === 'kept') return saved;
    const removed = await ctx.use(locked(input.lock, attemptGit(git.removeWorktree(path, true))));
    return removed.ok ? saved : kept(`${path} was not removed: ${removed.detail}`);
  });
}
