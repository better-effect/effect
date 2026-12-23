import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { Declined } from '@better-effect/zf-model';
import type { Exec, GitPort, Prompter } from '@better-effect/zf-ports';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import { confirmAndMove } from './go-move.ts';

export const LOCKFILE = 'pnpm-lock.yaml';
export const INSTALL_LIMIT_MS = 20 * 60_000;
export const INSTALL_FIX = 'run pnpm install --frozen-lockfile in the main clone';

export interface MovedClone {
  readonly before: string | undefined;
  readonly after: string | undefined;
}

export interface MoveInput {
  readonly dryRun: boolean;
  readonly restart: boolean;
  readonly installOnMove: boolean;
  readonly prompter: Prompter;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly mainClone: string;
  readonly baseRef: string;
}

function headOf(git: GitPort, mainClone: string): Op<string | undefined> {
  return op('main-install-head')(async (ctx) => {
    const head = await ctx.use(tried(git.head(mainClone)));
    return head.ok ? head.value : undefined;
  });
}

function lockfileMoved(git: GitPort, moved: MovedClone): Op<boolean> {
  return op('main-install-lockfile-moved')(async (ctx) => {
    if (moved.before === undefined || moved.after === undefined) return false;
    if (moved.before === moved.after) return false;
    const changed = await ctx.use(tried(git.changedFiles(moved.before, moved.after, [LOCKFILE])));
    return changed.ok && changed.value.length > 0;
  });
}

function failureOf(ran: Ran): string | undefined {
  if (ran.kind === 'error') return ran.text;
  return ran.output.code === 0 ? undefined : `exit ${String(ran.output.code)}`;
}

export function installAfterMove(input: MoveInput, moved: MovedClone): Op<boolean> {
  return op('main-install-after-move')(async (ctx) => {
    if (input.dryRun || !input.installOnMove) return false;
    if (!(await ctx.use(lockfileMoved(input.git, moved)))) return false;
    input.prompter.say(
      `The lockfile changed on ${input.baseRef}; pnpm install runs in the main clone.`,
    );
    const ran = await ctx.use(
      ranOf(
        input.exec({
          command: 'pnpm',
          args: ['install', '--frozen-lockfile', '--prefer-offline'],
          cwd: input.mainClone,
          timeout: INSTALL_LIMIT_MS,
        }),
      ),
    );
    const failed = failureOf(ran);
    if (failed !== undefined) {
      input.prompter.say(`WARN pnpm install in the main clone failed (${failed}); ${INSTALL_FIX}`);
    }
    return failed === undefined;
  });
}

export function moveAndInstall(input: MoveInput): Op<MovedClone, Declined> {
  return op<{ errors: Declined }>('move-and-install')(async (ctx) => {
    const before = await ctx.use(headOf(input.git, input.mainClone));
    await ctx.use(
      confirmAndMove({
        dryRun: input.dryRun,
        prompter: input.prompter,
        git: input.git,
        mainClone: input.mainClone,
        baseRef: input.baseRef,
        restart: input.restart,
      }),
    );
    const after = await ctx.use(headOf(input.git, input.mainClone));
    const moved = { before, after };
    await ctx.use(installAfterMove(input, moved));
    return moved;
  });
}
