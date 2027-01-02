import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError, attempt } from '@better-effect/zf-model';
import type { GeneratorOutput, StateError } from '@better-effect/zf-model';
import { parseStrayStatus } from '@better-effect/zf-worktrees';
import type { StrayEntry } from '@better-effect/zf-worktrees';
import type { ActInput } from './finish-stage.ts';
import { isOutput } from './generate-memory.ts';
import { changedBy } from './proposal-upkeep.ts';

type Settled =
  | { readonly kind: 'settled'; readonly written: readonly string[] }
  | { readonly kind: 'failed' };

const FAILED: Settled = Object.freeze({ kind: 'failed' });
const SAME: Settled = Object.freeze({ kind: 'settled', written: Object.freeze([]) });
const UNTRACKED = '?? ';

interface OneRun {
  readonly path: string;
  readonly writes: GeneratorOutput;
  readonly before: readonly string[];
  readonly ok: boolean;
  readonly batch: boolean;
}

interface Undo {
  readonly path: string;
  readonly changed: readonly string[];
  readonly status: readonly string[];
  readonly staged: readonly string[];
}

function needsExpansion(line: string): boolean {
  const code = line.slice(0, UNTRACKED.length - 1);
  const name = line.slice(UNTRACKED.length);
  return name.startsWith('"') || name.endsWith('/') || code.includes('R') || code.includes('C');
}

function rowsOf(entry: StrayEntry): readonly string[] {
  const { index, tree, path, from } = entry;
  const row = `${index}${tree} ${path}`;
  if (from === undefined || (index !== 'R' && tree !== 'R')) return [row];
  return [row, `${index === 'R' ? 'D ' : ' D'} ${from}`];
}

export function literalStatus(a: ActInput, path: string): Op<readonly string[], GitError> {
  return op<{ errors: GitError }>('generated-literal-status')(async (inner) => {
    const { git } = a.d;
    const lines = await inner.use(git.status(path));
    if (!lines.some(needsExpansion)) return lines;
    const entries = parseStrayStatus(await inner.use(git.strayStatus(path)));
    if (entries === undefined) {
      return inner.fail(new GitError({ message: 'status-unreadable', args: [], stderr: '' }));
    }
    return entries.flatMap(rowsOf);
  });
}

function stagedIn(status: readonly string[]): readonly string[] {
  return status
    .filter((line) => !line.startsWith(' ') && !line.startsWith(UNTRACKED))
    .map((line) => line.slice(UNTRACKED.length));
}

function broughtBack(a: ActInput, undo: Undo): Op<void, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('generated-brought-back')(async (inner) => {
    const { git, files } = a.d;
    const { path, changed, status, staged } = undo;
    const added = changed.filter(
      (file) => status.includes(`${UNTRACKED}${file}`) && !staged.includes(file),
    );
    const edited = changed.filter((file) => !added.includes(file) && !staged.includes(file));
    if (staged.length > 0) await inner.use(git.restorePaths(path, staged));
    if (edited.length > 0) await inner.use(git.restoreUnstaged(path, edited));
    for (const file of added) await inner.use(files.remove(`${path}/${file}`));
  });
}

export function heldBack(
  a: ActInput,
  input: {
    readonly path: string;
    readonly before: readonly string[];
    readonly written: readonly string[];
  },
): Op<void, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('generated-held-back')(async (inner) => {
    const { path, before } = input;
    const changed = [...new Set(input.written)];
    const status = await inner.use(literalStatus(a, path));
    const stagedBefore = stagedIn(before);
    const staged = stagedIn(status).filter(
      (file) => changed.includes(file) && !stagedBefore.includes(file),
    );
    await inner.use(broughtBack(a, { path, changed, status, staged }));
  });
}

export function settledOutput(a: ActInput, input: OneRun): Op<Settled> {
  return op('generated-output')(async (inner) => {
    const { git } = a.d;
    const { path, writes, before, ok, batch } = input;
    const after = await inner.use(attempt(literalStatus(a, path)));
    if (after.kind !== 'ok') return FAILED;
    const changed = changedBy(before, after.value, (file) => isOutput(writes, file));
    if (changed.length === 0) return SAME;
    if (ok && batch) return { kind: 'settled', written: changed };
    let operation: Op<void, GitError | StateError>;
    if (ok) operation = git.stagePaths(path, changed);
    else if (batch) operation = heldBack(a, { path, before, written: changed });
    else operation = broughtBack(a, { path, changed, status: after.value, staged: [] });
    const done = await inner.use(attempt(operation));
    if (done.kind !== 'ok') return FAILED;
    return ok ? { kind: 'settled', written: changed } : SAME;
  });
}
