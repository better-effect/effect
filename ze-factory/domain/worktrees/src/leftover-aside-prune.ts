import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { asideAt } from './leftover-aside.ts';
import { inspectedCandidate } from './leftover-candidate.ts';
import type { Candidate } from './leftover-candidate.ts';
import { idleOf } from './leftover-owner.ts';
import { removeIfUnchanged } from './leftover-remove.ts';
import type { RemoveScope } from './leftover-remove.ts';
import { hiddenReason, nestedGitReason, untrustedReason } from './scratch-keep.ts';
import { saveThenRemoveScratch } from './scratch-save.ts';
import type { PatchSink } from './scratch-save.ts';
import { MAIN_REF } from './worktree-plan.ts';

export interface AsidePrune {
  readonly before: number;
  readonly sinkOf: (runID: string) => PatchSink;
  readonly write: (file: string, text: string) => Op<boolean>;
}
export type AsideEnd =
  | { readonly kind: 'not-due' }
  | { readonly kind: 'removed'; readonly why: string }
  | { readonly kind: 'kept'; readonly why: string };

type Saved =
  | { readonly kind: 'saved'; readonly files: readonly string[] }
  | { readonly kind: 'kept'; readonly why: string };

const NOT_DUE: AsideEnd = Object.freeze({ kind: 'not-due' });
const LOSSY = Object.freeze(/^Binary files .* differ$|\uFFFD/mu);

function kept(why: string): { readonly kind: 'kept'; readonly why: string } {
  return { kind: 'kept', why };
}

function placed(aside: AsidePrune, found: Candidate, range: string, text: string): Op<Saved> {
  return op('aside-commits-placed')(async (ctx) => {
    if (text.trim() === '') return { kind: 'saved', files: [] };
    if (LOSSY.test(text)) return kept('its commits hold bytes that a text patch cannot hold');
    const sink = aside.sinkOf(found.mark);
    const file = await ctx.use(sink.fileOf(`${found.name}-commits`));
    if (file === undefined) return kept('no place for the patch of its commits is known');
    const written = await ctx.use(aside.write(file, text));
    return written && (await ctx.use(sink.seal({ file, base: range })))
      ? { kind: 'saved', files: [file] }
      : kept(`the patch ${file} of its commits was not saved`);
  });
}

function commitsSaved(git: GitPort, aside: AsidePrune, found: Candidate): Op<Saved> {
  const { path } = found.entry;
  return op('aside-commits-saved')(async (ctx) => {
    if (found.work.own === 0) return { kind: 'saved', files: [] };
    const ref = found.remote ? `origin/${found.branch}` : MAIN_REF;
    const base = await ctx.use(attemptGit(git.revParse(ref)));
    if (!base.ok || base.value === undefined) return kept(`the commit of ${ref} cannot be read`);
    const range = `${base.value}...${found.work.head}`;
    const text = await ctx.use(attemptGit(git.diff(path, range, false)));
    if (!text.ok) return kept(`its commits cannot be read: ${text.detail}`);
    return ctx.use(placed(aside, found, range, text.value));
  });
}

function removedClean(git: GitPort, scope: RemoveScope, found: Candidate): Op<Saved> {
  return op('aside-removed-clean')(async (ctx) => {
    const gone = await ctx.use(attemptGit(scope.lock.run(removeIfUnchanged(git, scope, found))));
    if (!gone.ok) return kept(`it was not removed: ${gone.detail}`);
    if (gone.value === true) return { kind: 'saved', files: [] };
    return kept(gone.value ?? 'its owner changed');
  });
}

function removedDirty(
  git: GitPort,
  scope: RemoveScope,
  aside: AsidePrune,
  found: Candidate,
): Op<Saved> {
  return op('aside-removed-dirty')(async (ctx) => {
    const { name, entry, mark } = found;
    const sink = aside.sinkOf(mark);
    const saved = await ctx.use(
      saveThenRemoveScratch(git, { path: entry.path, name, lock: scope.lock, sink }),
    );
    return saved.kind === 'removed' ? { kind: 'saved', files: [saved.patch] } : kept(saved.reason);
  });
}

function savedAndRemoved(
  git: GitPort,
  scope: RemoveScope,
  aside: AsidePrune,
  found: Candidate,
): Op<AsideEnd> {
  const { path } = found.entry;
  return op('aside-saved-and-removed')(async (ctx) => {
    if (found.work.ignored.length > 0) {
      return kept(`${String(found.work.ignored.length)} ignored work files`);
    }
    for (const check of [
      untrustedReason(git, path),
      hiddenReason(git, path),
      nestedGitReason(git, path),
    ]) {
      const why = await ctx.use(check);
      if (why !== undefined) return kept(why);
    }
    const commits = await ctx.use(commitsSaved(git, aside, found));
    if (commits.kind === 'kept') return commits;
    const gone = await ctx.use(
      found.work.dirty.length > 0
        ? removedDirty(git, scope, aside, found)
        : removedClean(git, scope, found),
    );
    if (gone.kind === 'kept') return gone;
    const files = [...commits.files, ...gone.files].join(' and ');
    return { kind: 'removed', why: `it was set aside, and its work is saved in ${files}` };
  });
}

export function pruneAside(
  git: GitPort,
  scope: RemoveScope,
  aside: AsidePrune,
  found: Candidate,
): Op<AsideEnd> {
  const { entry, mark, branch, remote } = found;
  return op('prune-aside-leftover')(async (ctx) => {
    const at = await ctx.use(asideAt(git, entry.path));
    if (at === undefined || at >= aside.before) return NOT_DUE;
    if ((await ctx.use(idleOf(git, scope, entry, mark))) === undefined) return NOT_DUE;
    const full = await ctx.use(inspectedCandidate(git, { entry, branch, remote, mark }));
    if (full === undefined) return kept('it could not be inspected');
    return ctx.use(savedAndRemoved(git, scope, aside, full));
  });
}
