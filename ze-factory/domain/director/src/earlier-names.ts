import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { startedAtOf } from '@better-effect/zf-model';
import type { DirectorConfig, StateError } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { earlierOwnerOf, foreignReason } from '@better-effect/zf-worktrees';
import type { EarlierRule, StandingOf } from '@better-effect/zf-worktrees';
import { DAY_MS } from './housekeeping.ts';

export const EARLIER_QUIET_MS: number = 2 * DAY_MS;
const QUIET_READ_MS = 60_000;

export interface EarlierNamesInput {
  readonly files: Pick<RunFiles, 'list'>;
  readonly roots: readonly string[];
  readonly now: () => number;
}

export function runRootsOf(
  commonDir: string,
  config: Pick<DirectorConfig, 'scratchFolder' | 'earlierScratchFolders'>,
): readonly string[] {
  return [config.scratchFolder, ...config.earlierScratchFolders].map((folder) =>
    path.join(commonDir, folder),
  );
}

function newestStart(input: EarlierNamesInput, owner: string): Op<number | undefined> {
  return op('earlier-newest-start')(async (task) => {
    let newest: number | undefined;
    for (const root of input.roots) {
      const folder = path.join(root, path.dirname(owner), path.basename(owner));
      const names = await task.use(settle(input.files.list(folder)));
      if (names.kind !== 'ok') return undefined;
      for (const name of names.value) {
        newest = Math.max(newest ?? 0, startedAtOf(name) ?? 0);
      }
    }
    return newest;
  });
}

export function earlierRuleOf(input: EarlierNamesInput): EarlierRule {
  return {
    isQuiet: (owner) =>
      op('earlier-is-quiet')(async (task) => {
        const newest = await task.use(newestStart(input, owner));
        return newest !== undefined && newest > 0 && input.now() - newest >= EARLIER_QUIET_MS;
      }),
  };
}

export function heldQuietOf(rule: EarlierRule, now: () => number): EarlierRule {
  const known = new Map<string, { readonly at: number; readonly isQuiet: boolean }>();
  return {
    isQuiet: (owner) =>
      op('earlier-held-quiet')(async (task) => {
        const seen = known.get(owner);
        const at = now();
        if (seen !== undefined && at >= seen.at && at - seen.at < QUIET_READ_MS) {
          return seen.isQuiet;
        }
        const isQuiet = await task.use(rule.isQuiet(owner));
        known.set(owner, { at, isQuiet });
        return isQuiet;
      }),
  };
}

export interface ForeignInput {
  readonly owner: string;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly earlier: EarlierRule | undefined;
  readonly read: (admin: string) => Op<string | undefined, StateError>;
}

export function foreignOf(input: ForeignInput, admin: string): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('cleanup-foreign')(async (task) => {
    const text = await task.use(input.read(admin));
    const why = foreignReason(input, text);
    if (why === undefined) return undefined;
    const [mark = '', instance = ''] = (text ?? '').split('\n').map((line) => line.trim());
    const owner = earlierOwnerOf(input.owner, mark);
    if (input.earlier === undefined || owner === undefined || instance === '') return why;
    if (!(await task.use(input.earlier.isQuiet(owner)))) return why;
    return (await task.use(input.standing(mark))) === 'ended' ? undefined : why;
  });
}
