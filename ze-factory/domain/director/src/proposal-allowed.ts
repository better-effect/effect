import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, commitAllowOf } from '@better-effect/zf-model';
import type { CommitAllowEntry, StateError } from '@better-effect/zf-model';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { retry, stop } from './proposal-common.ts';
import { namesOf } from './proposal-format.ts';

const HUNK = '@@ ';

export function allowedPathsOf(a: ActInput, held: Held): readonly string[] {
  return commitAllowOf(a.d.commitAllow, held.run.issue).map((entry) => entry.path);
}

export function addedLinesOf(diff: string): readonly string[] | undefined {
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const first = lines.findIndex((line) => line.startsWith(HUNK));
  if (first === -1) return undefined;
  const body = lines.slice(first).filter((line) => !line.startsWith(HUNK));
  const added = body.filter((line) => line.startsWith('+'));
  const kept = body.filter((line) => line === '' || line.startsWith(' '));
  return added.length + kept.length === body.length
    ? added.map((line) => line.slice(1))
    : undefined;
}

export function addsExactly(diff: string, wanted: readonly string[]): boolean {
  const added = addedLinesOf(diff);
  return added?.length === wanted.length && added.every((line, at) => line === wanted[at]);
}

export function allowedDiffText(path: string, wanted: readonly string[]): string {
  const lines = wanted.map((line) => JSON.stringify(line)).join(', ');
  return `The director commits ${JSON.stringify(path)} only when the change adds exactly these lines and removes none: ${lines}. Your change of that file is different. Add no other line, also no empty line. Correct it or restore the file.`;
}

export function allowedOnceText(path: string): string {
  return `The branch already holds a change of ${JSON.stringify(path)}. The director commits that file one time. Restore it to the text of the last commit. When the committed text is wrong, end with the outcome blocked: a person must correct it.`;
}

type Limited = CommitAllowEntry & { readonly addsOnly: readonly string[] };

function limitedOf(a: ActInput, held: Held): readonly Limited[] {
  return commitAllowOf(a.d.commitAllow, held.run.issue).flatMap((entry) =>
    entry.addsOnly === undefined ? [] : [{ ...entry, addsOnly: entry.addsOnly }],
  );
}

export function allowedDiffStep(
  a: ActInput,
  held: Held,
  cwd: string,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('allowed-diff')(async (inner) => {
    const limited = limitedOf(a, held);
    if (limited.length === 0) return undefined;
    const staged = await inner.use(attempt(a.d.git.stagedPaths(cwd)));
    if (staged.kind !== 'ok') return stop('director-commit-failed');
    const names = staged.value.map((each) => each.path);
    const touched = limited.filter((entry) => names.includes(entry.path));
    if (touched.length === 0) return undefined;
    const before = await inner.use(namesOf(a, cwd, 'HEAD'));
    if (before === undefined) return stop('director-commit-failed');
    for (const { path, addsOnly } of touched) {
      if (before.includes(path)) return inner.use(retry(a, held, allowedOnceText(path)));
      const diff = await inner.use(attempt(a.d.git.diffCached(cwd, [path])));
      if (diff.kind !== 'ok') return stop('director-commit-failed');
      if (!addsExactly(diff.value, addsOnly)) {
        return inner.use(retry(a, held, allowedDiffText(path, addsOnly)));
      }
    }
    return undefined;
  });
}
