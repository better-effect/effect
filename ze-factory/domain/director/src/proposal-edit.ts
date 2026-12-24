import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { ChangedPath } from '@better-effect/zf-ports';
import {
  RESUMED_FILE,
  openMergeOf,
  repairedOnly,
  stageOpenMerge,
} from '@better-effect/zf-worktrees';
import { parseJson } from '@better-effect/tools-io';
import { isArray, isString } from '@better-effect/kernel/guards';
import { patchRun, runnerFileOf } from './finish-common.ts';
import { GO } from './finish-stage.ts';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { commitRecorded, headProblem, retry, stop, unsafeSegment } from './proposal-common.ts';
import { formatChanged } from './proposal-format.ts';
import { workspaceUpkeep } from './proposal-upkeep.ts';
import type { Change } from './proposal-common.ts';

export const MAX_EDIT_PATHS = 100;
export const NO_CHANGE_TEXT = 'You changed no file of the worktree.';
export const FORMATTED_AWAY_TEXT =
  'The director formats your files before it commits them. After that no change was left: the files are as they were before your edit.';
export const DIRTY_TEXT =
  'The worktree holds changes. Send `change` with `base` and `message` so that the director commits them, or restore the files.';
export const REPAIRED_TEXT =
  'The worktree holds files that the director repaired, the lockfile or tsconfig files. Send `change` with `base` and `message` so that the director commits them with the push, or end with no push.';
export const MERGE_PATHS_FILE = 'merge-conflicts.json';
const WORK_OUTCOMES: readonly string[] = Object.freeze(['completed', 'handed-off']);
const LISTED_PATHS = 10;
const REMOVE_DETAIL = 300;

function named(paths: readonly string[]): string {
  const shown = paths.slice(0, LISTED_PATHS).map((each) => JSON.stringify(each));
  const more =
    paths.length > LISTED_PATHS ? ` and ${String(paths.length - LISTED_PATHS)} more` : '';
  return `${shown.join(', ')}${more}`;
}

function unsafePath(file: string): boolean {
  return /\p{Cc}/u.test(file) || file.split('/').some(unsafeSegment);
}

export function editProblem(paths: readonly ChangedPath[]): string | undefined {
  if (paths.length === 0) return NO_CHANGE_TEXT;
  if (paths.length > MAX_EDIT_PATHS) {
    return `You changed ${String(paths.length)} files. The director commits at most ${String(MAX_EDIT_PATHS)} files. Restore the files that this task does not need.`;
  }
  const odd = paths.filter((each) => !each.regular).map((each) => each.path);
  if (odd.length > 0) {
    return `The director commits plain files only. These entries are a link, a folder with its own repository, a submodule, a file with a new mode or an unmerged file: ${named(odd)}. Restore them.`;
  }
  const unsafe = paths.map((each) => each.path).filter(unsafePath);
  return unsafe.length === 0
    ? undefined
    : `The director commits no file with these paths: ${named(unsafe)}. Restore them.`;
}

export function digestOfEdit(paths: readonly ChangedPath[], head: string): string {
  const names = paths.map((each) => each.path).toSorted();
  return createHash('sha256')
    .update(`${names.join('\0')}\0${head}`)
    .digest('hex');
}

export function strayEdits(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('stray-edits')(async (inner) => {
    if ((a.result.requests ?? []).length > 0) return GO;
    const status = await inner.use(attempt(a.d.git.status(path)));
    if (status.kind !== 'ok' || status.value.length === 0 || repairedOnly(status.value)) return GO;
    if (!WORK_OUTCOMES.includes(a.result.outcome)) {
      const merge = await inner.use(openMergeOf(a.d.git, path));
      if (merge !== undefined) return GO;
    }
    return inner.use(retry(a, held, DIRTY_TEXT));
  });
}

interface EditInput {
  readonly path: string;
  readonly head: string;
  readonly change: Change;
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
      if (clean) return replayed(held, input) ? GO : inner.use(adopted(a, held, input));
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

function stagedEdit(
  a: ActInput,
  held: Held,
  input: EditInput & { readonly found: readonly ChangedPath[]; readonly merging: boolean },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('edit-staged')(async (inner) => {
    const { d } = a;
    const { path, head, change, found, merging } = input;
    const problem = merging && found.length === 0 ? undefined : editProblem(found);
    if (problem !== undefined) return inner.use(retry(a, held, problem));
    const files = found.map((each) => each.path);
    await inner.use(formatChanged(a, held, { path, files }));
    const left = await inner.use(attempt(d.git.changedPaths(path)));
    if (left.kind !== 'ok') return stop('director-commit-failed');
    if (left.value.length === 0 && !merging) {
      return inner.use(retry(a, held, FORMATTED_AWAY_TEXT));
    }
    const staged = await inner.use(attempt(d.git.stagePaths(path, files)));
    if (staged.kind !== 'ok') return stop('director-commit-failed');
    const upkept = await inner.use(workspaceUpkeep(a, held, { path, files }));
    if (upkept.kind === 'refused') return inner.use(retry(a, held, upkept.text));
    if (upkept.kind === 'failed') return stop('director-commit-failed');
    return inner.use(
      commitRecorded(a, held, {
        path,
        head,
        change,
        digestOf: (after) => digestOfEdit(found, after),
      }),
    );
  });
}

function storedPaths(text: string | undefined): readonly string[] {
  const parsed = parseJson(text ?? '');
  return parsed.kind === 'ok' && isArray(parsed.value) ? parsed.value.filter(isString) : [];
}

function conflictedOf(a: ActInput, held: Held, path: string): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('edit-conflicted')(async (inner) => {
    const merge = await inner.use(openMergeOf(a.d.git, path));
    if (merge === undefined) return [];
    const { runDir } = held.run;
    const stored = storedPaths(await inner.use(runnerFileOf(a.d, runDir, MERGE_PATHS_FILE)));
    const all = [...new Set([...stored, ...merge.unmerged])].toSorted();
    if (all.length > stored.length) {
      await inner.use(a.d.files.write(runDir, MERGE_PATHS_FILE, JSON.stringify(all)));
    }
    return all;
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
    const conflicted = await inner.use(conflictedOf(a, held, path));
    const merge = await inner.use(stageOpenMerge(a.d, path, conflicted));
    if (merge.kind === 'markers') return inner.use(retry(a, held, merge.text));
    if (merge.kind === 'failed') return stop('director-commit-failed');
    const found = await inner.use(attempt(a.d.git.changedPaths(path)));
    if (found.kind !== 'ok') return stop('director-commit-failed');
    if (merge.kind === 'merge') {
      const own = found.value.filter((each) => !merge.theirs.includes(each.path));
      return inner.use(stagedEdit(a, held, { ...input, found: own, merging: true }));
    }
    if (found.value.length === 0 && resumedWork(a, held)) {
      return inner.use(adopted(a, held, input));
    }
    return inner.use(stagedEdit(a, held, { ...input, found: found.value, merging: false }));
  });
}
