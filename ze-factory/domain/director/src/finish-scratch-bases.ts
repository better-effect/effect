import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, RUN_FILES } from '@better-effect/zf-model';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { scratchRootOf, slotRoomPathOf } from '@better-effect/zf-worktrees';
import { runnerFileOf } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

interface Recorded {
  readonly path: string;
  readonly sha: string;
}

interface OwnPlaces {
  readonly root: string;
  readonly room: string;
}

function recordedOf(line: string, own: OwnPlaces): readonly Recorded[] {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const { path, sha } = parsed.value;
  if (!isString(path) || !isString(sha) || sha === '') return [];
  const safe = !path.split('/').includes('..') && !path.includes('//');
  return safe && (path === own.room || path.startsWith(own.root)) ? [{ path, sha }] : [];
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

export function scratchBasesOf(d: Scratched, run: RunRecord, slot: string): Op<readonly string[]> {
  return op('finish-scratch-bases')(async (ctx) => {
    const own = {
      root: `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`,
      room: slotRoomPathOf(d.mainClone, d.worktreesFolder, slot),
    };
    const text = await ctx.use(attempt(scratchListText(d, run)));
    const lines = text.kind === 'ok' ? (text.value ?? '').split('\n') : [];
    const recorded = lines.flatMap((line) => recordedOf(line, own));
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
