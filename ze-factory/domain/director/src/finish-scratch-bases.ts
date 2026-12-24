import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, RUN_FILES } from '@better-effect/zf-model';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { scratchRootOf } from '@better-effect/zf-worktrees';
import { runnerFileOf } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

interface Recorded {
  readonly path: string;
  readonly sha: string;
}

function recordedOf(line: string, root: string): readonly Recorded[] {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const { path, sha } = parsed.value;
  if (!isString(path) || !isString(sha) || sha === '') return [];
  const safe = !path.split('/').includes('..') && !path.includes('//');
  return safe && path.startsWith(root) ? [{ path, sha }] : [];
}

type Scratched = Pick<
  FinishDeps,
  'files' | 'git' | 'mainClone' | 'worktreesFolder' | 'privateDirOf'
>;

export function scratchListText(
  d: Pick<Scratched, 'files' | 'privateDirOf'>,
  run: RunRecord,
): Op<string | undefined, StateError> {
  const dir = d.privateDirOf?.(run.runId) ?? run.runDir;
  return runnerFileOf(d, dir, RUN_FILES.scratchList);
}

export function scratchBasesOf(d: Scratched, run: RunRecord): Op<readonly string[]> {
  return op('finish-scratch-bases')(async (ctx) => {
    const root = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`;
    const text = await ctx.use(attempt(scratchListText(d, run)));
    const lines = text.kind === 'ok' ? (text.value ?? '').split('\n') : [];
    const recorded = lines.flatMap((line) => recordedOf(line, root));
    if (recorded.length === 0) return [];
    const trees = await ctx.use(attempt(d.git.worktrees()));
    const standing = trees.kind === 'ok' ? trees.value : [];
    const shas = recorded
      .filter((entry) =>
        standing.some((tree) => tree.path === entry.path && tree.head === entry.sha),
      )
      .map((entry) => entry.sha);
    return [...new Set(shas)];
  });
}
