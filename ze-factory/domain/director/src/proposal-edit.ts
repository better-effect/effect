import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { ChangedPath } from '@better-effect/zf-ports';
import { RESUMED_FILE, repairedOnly } from '@better-effect/zf-worktrees';
import { patchRun } from './finish-common.ts';
import { dirtyHandoff } from './finish-clean.ts';
import { GO } from './finish-stage.ts';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { earlyGatesStarted } from './finish-early-gates.ts';
import { headProblem, retry, stop, unsafePath } from './proposal-common.ts';
import { allowedPathsOf } from './proposal-allowed.ts';
import { attributesPathsOf, attributesStep, unplannedText } from './proposal-attributes.ts';
import { formatChanged, ownFiles } from './proposal-format.ts';
import { commitChecked } from './proposal-index.ts';
import { stuckStep } from './generate-failures.ts';
import { changedOnBranch, regenerated } from './proposal-generate.ts';
import type { Regenerated } from './proposal-generate.ts';
import { workspaceUpkeep } from './proposal-upkeep.ts';
import type { Change } from './proposal-common.ts';

export const MAX_EDIT_PATHS = 100;
export const NO_CHANGE_TEXT = 'You changed no file of the worktree.';
export const FORMATTED_AWAY_TEXT =
  'The director formats your files before it commits them. After that no change was left: the files are as they were before your edit.';
export const FORMATTED_COMMITS_TEXT =
  'The director formatted files of your earlier commits, because the format check of CI fails on them. Send `change` with `base` and `message` and no `patch` so that the director commits them, then hand off.';
export const DIRTY_TEXT =
  'The worktree holds changes. Send `change` with `base` and `message` so that the director commits them, or restore the files.';
export const REPAIRED_TEXT =
  'The worktree holds files that the director repaired, the lockfile or tsconfig files. Send `change` with `base` and `message` so that the director commits them with the push, or end with no push.';
const LISTED_PATHS = 10;
const REMOVE_DETAIL = 300;

function named(paths: readonly string[]): string {
  const shown = paths.slice(0, LISTED_PATHS).map((each) => JSON.stringify(each));
  const more =
    paths.length > LISTED_PATHS ? ` and ${String(paths.length - LISTED_PATHS)} more` : '';
  return `${shown.join(', ')}${more}`;
}

export function editProblem(
  paths: readonly ChangedPath[],
  own: readonly string[] = [],
  allowed: readonly string[] = [],
): string | undefined {
  if (paths.length === 0) return NO_CHANGE_TEXT;
  const known = new Set(own);
  const counted = paths.filter((each) => !known.has(each.path)).length;
  if (counted > MAX_EDIT_PATHS) {
    return `You changed ${String(counted)} files. The director commits at most ${String(MAX_EDIT_PATHS)} files. Restore the files that this task does not need.`;
  }
  const odd = paths.filter((each) => !each.regular).map((each) => each.path);
  if (odd.length > 0) {
    return `The director commits plain files only. These entries are a link, a folder with its own repository, a submodule, a file with a new mode or an unmerged file: ${named(odd)}. Restore them.`;
  }
  const unsafe = paths
    .map((each) => each.path)
    .filter((file) => unsafePath(file) && !allowed.includes(file));
  return unsafe.length === 0
    ? undefined
    : `The director commits no file with these paths: ${named(unsafe)}. Restore them.${unplannedText(unsafe)}`;
}

export function digestOfEdit(paths: readonly ChangedPath[], head: string): string {
  const names = paths.map((each) => each.path).toSorted();
  return createHash('sha256')
    .update(`${names.join('\0')}\0${head}`)
    .digest('hex');
}

export function strayEdits(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('stray-edits')(async (inner) => {
    if ((a.result.requests ?? []).length > 0 || dirtyHandoff(a.result.effects)) return GO;
    const status = await inner.use(attempt(a.d.git.status(path)));
    if (status.kind !== 'ok' || status.value.length === 0 || repairedOnly(status.value)) return GO;
    return inner.use(retry(a, held, DIRTY_TEXT));
  });
}

interface EditInput {
  readonly path: string;
  readonly head: string;
  readonly change: Change;
}

interface EditFilesInput extends EditInput {
  readonly changed: readonly ChangedPath[];
  readonly files: readonly string[];
}

function replayed(held: Held, input: EditInput): boolean {
  const { proposal } = held.run;
  return proposal?.base === input.change.base && proposal.head === input.head;
}

function resumedWork(a: ActInput, held: Held): boolean {
  return (
    held.run.proposal === undefined && a.order.inputs.some((item) => item.name === RESUMED_FILE)
  );
}

function adopted(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-adopted')(async (inner) => {
    const { head } = input;
    const proposal = { base: head, head, digest: digestOfEdit([], head), verified: false };
    await inner.use(patchRun(a.d, held.slot.slot, (r) => ({ ...r, proposal })));
    return GO;
  });
}

function staleOrReplay(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-stale')(async (inner) => {
    if (replayed(held, input) || resumedWork(a, held)) {
      const found = await inner.use(attempt(a.d.git.changedPaths(input.path)));
      const clean = found.kind === 'ok' && found.value.length === 0;
      if (clean) return replayed(held, input) ? GO : inner.use(cleanEdit(a, held, input));
    }
    return inner.use(
      retry(a, held, `Stale change. Read the updated files and use base ${input.head}`),
    );
  });
}

export function removeProblem(paths: readonly string[]): string | undefined {
  const unsafe = paths.filter((each) => each.startsWith('/') || unsafePath(each));
  return unsafe.length === 0
    ? undefined
    : `The director removes no file with these paths: ${named(unsafe)}. Name paths of files from the root of the worktree.`;
}

type GenerationStop = Step | { readonly kind: 'retry'; readonly text: string };
type CompletedGeneration = Extract<Regenerated, { readonly kind: 'done' }>;

function generationStopped(made: Regenerated): GenerationStop | undefined {
  if (made.kind === 'broken') return { kind: 'retry', text: made.notes.join(' ') };
  if (made.kind === 'stuck') return stuckStep(made.cause);
  return made.kind === 'failed' ? stop('director-commit-failed') : undefined;
}

function completedGeneration(
  a: ActInput,
  held: Held,
  made: Regenerated,
): Op<CompletedGeneration | Step, StateError> {
  return op<{ errors: StateError }>('edit-generation-result')(async (inner) => {
    const stopped = generationStopped(made);
    if (stopped?.kind === 'retry') return inner.use(retry(a, held, stopped.text));
    if (stopped !== undefined) return stopped;
    return made.kind === 'done' ? made : stop('director-commit-failed');
  });
}

function removed(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-removed')(async (inner) => {
    const paths = input.change.remove ?? [];
    if (paths.length === 0) return GO;
    const problem = removeProblem(paths);
    if (problem !== undefined) return inner.use(retry(a, held, problem));
    const gone = await inner.use(attempt(a.d.git.removePaths(input.path, paths)));
    if (gone.kind === 'ok') return GO;
    return inner.use(
      retry(
        a,
        held,
        `The director cannot remove ${named(paths)}: each path must be a file of the repository that you did not edit in this round. Git said: ${gone.error.message.slice(0, REMOVE_DETAIL)}`,
      ),
    );
  });
}

function formattedOwn(
  a: ActInput,
  held: Held,
  path: string,
): Op<readonly ChangedPath[] | undefined, StateError> {
  return op<{ errors: StateError }>('edit-formatted-own')(async (inner) => {
    const own = await inner.use(ownFiles(a, path));
    await inner.use(formatChanged(a, held, { path, files: own }));
    const left = await inner.use(attempt(a.d.git.changedPaths(path)));
    return left.kind === 'ok' ? left.value : undefined;
  });
}

function cleanEdit(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-clean')(async (inner) => {
    const found = await inner.use(formattedOwn(a, held, input.path));
    if (found === undefined) return stop('director-commit-failed');
    if (found.length > 0) return inner.use(stagedEdit(a, held, { ...input, found }));
    const settled = resumedWork(a, held) ? adopted : generatedOnly;
    return inner.use(settled(a, held, input));
  });
}

export function formattedHandoff(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('handoff-formatted')(async (inner) => {
    const found = await inner.use(formattedOwn(a, held, path));
    if (found === undefined) return stop('director-commit-failed');
    if (found.length === 0) return GO;
    return inner.use(retry(a, held, FORMATTED_COMMITS_TEXT));
  });
}

function generatedEdit(
  a: ActInput,
  held: Held,
  input: EditFilesInput & {
    readonly upkept: readonly string[];
  },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-generated-output')(async (inner) => {
    const { path, head, change, changed, files, upkept } = input;
    const sources = await inner.use(changedOnBranch(a, path, files));
    const beside = earlyGatesStarted(a, held, { path, message: change.message });
    const made = await inner.use(regenerated(a, held, { path, files: sources, beside }));
    const completed = await inner.use(completedGeneration(a, held, made));
    if (completed.kind !== 'done') return completed;
    return inner.use(
      commitChecked(a, held, {
        path,
        head,
        change,
        digestOf: (after) => digestOfEdit(changed, after),
        allowed: [...files, ...upkept, ...completed.written],
        notes: completed.notes,
      }),
    );
  });
}

function stagedFiles(a: ActInput, held: Held, input: EditFilesInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-staged-files')(async (inner) => {
    const { path, head, change, changed, files } = input;
    const unfit = await inner.use(attributesStep(a, held, { path, head, files }));
    if (unfit !== undefined) return unfit;
    const staged = await inner.use(attempt(a.d.git.stagePaths(path, files)));
    if (staged.kind !== 'ok') return stop('director-commit-failed');
    const upkept = await inner.use(workspaceUpkeep(a, held, { path, files }));
    if (upkept.kind === 'refused') return inner.use(retry(a, held, upkept.text));
    if (upkept.kind === 'failed') return stop('director-commit-failed');
    return inner.use(
      generatedEdit(a, held, { path, head, change, changed, files, upkept: upkept.files }),
    );
  });
}

function stagedEdit(
  a: ActInput,
  held: Held,
  input: EditInput & { readonly found: readonly ChangedPath[] },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-staged')(async (inner) => {
    const { path, head, change, found } = input;
    const own = await inner.use(ownFiles(a, path));
    const allowed = [...allowedPathsOf(a, held), ...attributesPathsOf(a.order)];
    const problem = editProblem(found, own, allowed);
    if (problem !== undefined) return inner.use(retry(a, held, problem));
    const edited = found.map((each) => each.path);
    await inner.use(formatChanged(a, held, { path, files: [...new Set([...edited, ...own])] }));
    const left = await inner.use(attempt(a.d.git.changedPaths(path)));
    if (left.kind !== 'ok') return stop('director-commit-failed');
    if (left.value.length === 0) return inner.use(retry(a, held, FORMATTED_AWAY_TEXT));
    const files = left.value.map((each) => each.path);
    return inner.use(stagedFiles(a, held, { path, head, change, changed: left.value, files }));
  });
}

function gatesAgain(a: ActInput, held: Held, head: string): Op<boolean, StateError> {
  return op<{ errors: StateError }>('edit-gates-again')(async (inner) => {
    const { proposal } = held.run;
    if (a.order.state !== 'red' || proposal?.verified !== false || proposal.head !== head)
      return false;
    await inner.use(
      patchRun(a.d, held.slot.slot, (r) => ({ ...r, proposal: { ...proposal, base: head } })),
    );
    return true;
  });
}

function generatedOnly(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-generated')(async (inner) => {
    const { path, head, change } = input;
    const sources = await inner.use(changedOnBranch(a, path, []));
    const made = await inner.use(regenerated(a, held, { path, files: sources, fresh: true }));
    const completed = await inner.use(completedGeneration(a, held, made));
    if (completed.kind !== 'done') return completed;
    const { written, notes } = completed;
    if (written.length === 0) {
      if (await inner.use(gatesAgain(a, held, head))) return { ...GO, extra: notes };
      return inner.use(retry(a, held, [NO_CHANGE_TEXT, ...notes].join(' ')));
    }
    const outputs = written.map((file) => ({ path: file, regular: true }));
    return inner.use(
      commitChecked(a, held, {
        path,
        head,
        change,
        digestOf: (after) => digestOfEdit(outputs, after),
        allowed: written,
        notes,
      }),
    );
  });
}

export function editProposal(a: ActInput, held: Held, input: EditInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-proposal')(async (inner) => {
    const { path, head, change } = input;
    const invalid = headProblem(change);
    if (invalid !== undefined) return inner.use(retry(a, held, invalid));
    if (change.base !== head) return inner.use(staleOrReplay(a, held, input));
    const cleared = await inner.use(removed(a, held, input));
    if (cleared.kind !== 'go') return cleared;
    const found = await inner.use(attempt(a.d.git.changedPaths(path)));
    if (found.kind !== 'ok') return stop('director-commit-failed');
    if (found.value.length === 0) return inner.use(cleanEdit(a, held, input));
    return inner.use(stagedEdit(a, held, { ...input, found: found.value }));
  });
}
