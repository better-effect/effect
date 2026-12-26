import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitError, StateError } from '@better-effect/zf-model';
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
  readonly writes: string;
  readonly before: readonly string[];
  readonly ok: boolean;
  readonly batch: boolean;
}

function broughtBack(
  a: ActInput,
  path: string,
  changed: readonly string[],
  status: readonly string[],
): Op<void, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('generated-brought-back')(async (inner) => {
    const { git, files } = a.d;
    const added = changed.filter((file) => status.includes(`${UNTRACKED}${file}`));
    const edited = changed.filter((file) => !added.includes(file));
    if (edited.length > 0) await inner.use(git.restoreUnstaged(path, edited));
    for (const file of added) await inner.use(files.remove(`${path}/${file}`));
  });
}

export function heldBack(
  a: ActInput,
  path: string,
  written: readonly string[],
): Op<void, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('generated-held-back')(async (inner) => {
    await inner.use(a.d.git.restorePaths(path, written));
  });
}

export function settledOutput(a: ActInput, input: OneRun): Op<Settled> {
  return op('generated-output')(async (inner) => {
    const { git } = a.d;
    const { path, writes, before, ok, batch } = input;
    const after = await inner.use(attempt(git.status(path)));
    if (after.kind !== 'ok') return FAILED;
    const changed = changedBy(before, after.value, (file) => isOutput(writes, file));
    if (changed.length === 0) return SAME;
    if (ok && batch) return { kind: 'settled', written: changed };
    let operation: Op<void, GitError | StateError>;
    if (ok) operation = git.stagePaths(path, changed);
    else if (batch) operation = git.restorePaths(path, changed);
    else operation = broughtBack(a, path, changed, after.value);
    const done = await inner.use(attempt(operation));
    if (done.kind !== 'ok') return FAILED;
    return ok ? { kind: 'settled', written: changed } : SAME;
  });
}
