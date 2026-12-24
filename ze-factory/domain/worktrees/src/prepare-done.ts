import { recover } from '@better-effect/core';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { RunFiles } from '@better-effect/zf-state';

export const PREPARE_DONE_FILE = 'prepare-done.json';

export interface DonePlace {
  readonly privateDir?: string | undefined;
  readonly worktree: string;
  readonly head?: string | undefined;
}
export interface DoneSteps {
  readonly has: (args: readonly string[]) => boolean;
  readonly add: (args: readonly string[]) => Op<void>;
}

function storedSteps(text: string | undefined, place: DonePlace): readonly string[] {
  const parsed = settleSync((): unknown => JSON.parse(text ?? ''));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const { worktree, head, steps } = parsed.value;
  if (worktree !== place.worktree || head !== place.head || !isArray(steps)) return [];
  return steps.filter(isString);
}

export function doneStepsOf(files: RunFiles, place: DonePlace): Op<DoneSteps> {
  return op('prepare-done-steps')(async (ctx) => {
    const { privateDir, worktree, head } = place;
    if (privateDir === undefined || head === undefined || head === '') {
      return {
        has: () => false,
        add: () => op('prepare-step-not-kept')(async () => Promise.resolve()),
      };
    }
    const file = `${privateDir}/${PREPARE_DONE_FILE}`;
    const text = await ctx.use(
      recover(files.readText(file), { StateError: (): undefined => undefined }),
    );
    const steps = new Set(storedSteps(text, place));
    return {
      has: (args) => steps.has(args.join(' ')),
      add: (args) => {
        steps.add(args.join(' '));
        return recover(
          files.writeText(file, JSON.stringify({ worktree, head, steps: [...steps] })),
          {
            StateError: (): undefined => undefined,
          },
        );
      },
    };
  });
}
