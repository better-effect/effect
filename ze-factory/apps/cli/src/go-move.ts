import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Declined } from '@better-effect/zf-model/internal/errors.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { Prompter } from '@better-effect/zf-ports/internal/prompter.ts';
import { confirm } from './summary.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export const DIRTY_STAY = 'The main clone has changed files, so it does not move to the base ref.';

export function moveAfterGo(
  git: GitPort,
  input: {
    readonly mainClone: string;
    readonly baseRef: string;
    readonly say: (line: string) => void;
  },
): Op<void> {
  return op('move-after-go')(async (ctx) => {
    const head = await ctx.use(tried(git.head(input.mainClone)));
    const base = await ctx.use(tried(git.revParse(input.baseRef)));
    if (!head.ok || !base.ok || base.value === undefined || head.value === base.value) return;
    const changed = await ctx.use(tried(git.status(input.mainClone)));
    if (!changed.ok || changed.value.length > 0) {
      input.say(DIRTY_STAY);
      return;
    }
    const moved = await ctx.use(tried(git.standOn(input.baseRef)));
    if (!moved.ok) {
      input.say(`The main clone did not move to ${input.baseRef}: ${moved.error.message}`);
    }
  });
}

export function confirmAndMove(input: {
  readonly dryRun: boolean;
  readonly prompter: Prompter;
  readonly git: GitPort;
  readonly mainClone: string;
  readonly baseRef: string;
}): Op<void, Declined> {
  return op<{ errors: Declined }>('confirm-and-move')(async (ctx) => {
    if (input.dryRun) return;
    await ctx.use(confirm(input.prompter));
    await ctx.use(
      moveAfterGo(input.git, {
        mainClone: input.mainClone,
        baseRef: input.baseRef,
        say: input.prompter.say,
      }),
    );
  });
}
