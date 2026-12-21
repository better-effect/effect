import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { operationReason } from './operation.ts';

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

function holdsGitlink(raw: string): boolean {
  return /^:(?:\d{6} 160000|160000 \d{6}) /mu.test(raw);
}

function locked<A>(lock: SerialLock | undefined, work: Op<A>): Op<A> {
  return lock === undefined ? work : lock.run(work);
}

function kept(reason: string): ScratchSaved {
  return { kind: 'kept', reason };
}

function stagedOf(git: GitPort, path: string): Op<string | ScratchSaved> {
  return op('scratch-staged')(async (ctx) => {
    const staged = await ctx.use(attemptGit(git.stageAll(path)));
    if (!staged.ok) return kept(`the changes of ${path} cannot be staged: ${staged.detail}`);
    const raw = await ctx.use(attemptGit(git.diffCachedRaw(path)));
    if (!raw.ok) return kept(`the changes of ${path} cannot be read: ${raw.detail}`);
    if (raw.value.trim() === '') return kept(`the changes of ${path} give an empty patch`);
    return holdsGitlink(raw.value)
      ? kept(`${path} holds a nested repository or worktree that a patch cannot hold`)
      : raw.value;
  });
}

function writtenOf(git: GitPort, input: ScratchSaveInput): Op<ScratchSaved> {
  const { path } = input;
  return op('scratch-written')(async (ctx) => {
    const base = await ctx.use(attemptGit(git.head(path)));
    if (!base.ok) return kept(`the head of ${path} cannot be read: ${base.detail}`);
    const file = await ctx.use(input.sink.fileOf(input.name));
    if (file === undefined) return kept(`no place for the patch of ${path} is known`);
    const written = await ctx.use(attemptGit(git.writePatch(path, file)));
    if (!written.ok) return kept(`the patch of ${path} cannot be written: ${written.detail}`);
    const checked = await ctx.use(attemptGit(git.checkPatchApplied(path, file)));
    if (!checked.ok) return kept(`the patch ${file} does not match ${path}: ${checked.detail}`);
    const sealed = await ctx.use(input.sink.seal({ file, base: base.value }));
    return sealed
      ? { kind: 'removed', patch: file, base: base.value }
      : kept(`the patch of ${path} was not saved or not read back`);
  });
}

export function saveThenRemoveScratch(git: GitPort, input: ScratchSaveInput): Op<ScratchSaved> {
  const { path } = input;
  return op('save-then-remove-scratch')(async (ctx) => {
    const busy = await ctx.use(operationReason(git, path));
    if (busy !== undefined) return kept(busy);
    const staged = await ctx.use(stagedOf(git, path));
    if (typeof staged !== 'string') return staged;
    const saved = await ctx.use(writtenOf(git, input));
    if (saved.kind === 'kept') return saved;
    const removed = await ctx.use(locked(input.lock, attemptGit(git.removeWorktree(path, true))));
    return removed.ok ? saved : kept(`${path} was not removed: ${removed.detail}`);
  });
}
