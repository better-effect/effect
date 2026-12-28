import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gitExtrasOf, tried } from '@better-effect/zf-model';
import type { Declined } from '@better-effect/zf-model';
import type { Exec, GitPort, Prompter } from '@better-effect/zf-ports';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import { watchedPaths } from '@better-effect/zf-director';
import type { DirectorConfig, Flags } from '@better-effect/zf-model';
import { confirmAndMove, moveAfterGo } from './go-move.ts';
import type { ContributeDeps } from './cli-types.ts';

export const LOCKFILE = 'pnpm-lock.yaml';
export const INSTALL_LIMIT_MS = 20 * 60_000;
export const RESUME_INSTALL_MS = 10 * 60_000;
export const INSTALL_FIX = 'run pnpm install --frozen-lockfile in the main clone';

export const NEWER_CODE_LINE =
  'The main clone moved to newer code or newer process files. The runner ends so that the supervisor starts it on the new code.';

export const STAYS_LINE =
  'The base ref holds newer runner code. This restart keeps the code that it runs, and the self-update checks the newer code first.';

export interface MovedClone {
  readonly before: string | undefined;
  readonly after: string | undefined;
  readonly newCode: boolean;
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
  readonly selfWatch?: readonly string[];
  readonly staysOld?: boolean;
}

export type InstallInput = Pick<
  MoveInput,
  'dryRun' | 'installOnMove' | 'git' | 'exec' | 'mainClone' | 'baseRef'
> & { readonly say: (line: string) => void; readonly limitMs?: number; readonly always?: boolean };

function headOf(git: GitPort, mainClone: string): Op<string | undefined> {
  return op('main-install-head')(async (ctx) => {
    const head = await ctx.use(tried(git.head(mainClone)));
    return head.ok ? head.value : undefined;
  });
}

function changedBetween(
  git: GitPort,
  moved: Pick<MovedClone, 'before' | 'after'>,
  paths: readonly string[],
): Op<boolean> {
  return op('main-install-changed-between')(async (ctx) => {
    if (moved.before === undefined || moved.after === undefined) return false;
    if (moved.before === moved.after) return false;
    const changed = await ctx.use(tried(git.changedFiles(moved.before, moved.after, paths)));
    return changed.ok && changed.value.length > 0;
  });
}

function failureOf(ran: Ran): string | undefined {
  if (ran.kind === 'error') return ran.text;
  return ran.output.code === 0 ? undefined : `exit ${String(ran.output.code)}`;
}

export function installClone(
  exec: Exec,
  mainClone: string,
  limitMs: number = INSTALL_LIMIT_MS,
): Op<string | undefined> {
  return op('main-install-clone')(async (ctx) => {
    const args = ['install', '--frozen-lockfile', '--prefer-offline'];
    const call = exec({ command: 'pnpm', args, cwd: mainClone, timeout: limitMs });
    return failureOf(await ctx.use(ranOf(call)));
  });
}

function installDue(input: InstallInput, moved: Pick<MovedClone, 'before' | 'after'>): Op<boolean> {
  return input.always === true
    ? op('main-install-always')(async () => Promise.resolve(moved.before !== moved.after))
    : changedBetween(input.git, moved, [LOCKFILE]);
}

export function installAfterMove(
  input: InstallInput,
  moved: Pick<MovedClone, 'before' | 'after'>,
): Op<boolean> {
  return op('main-install-after-move')(async (ctx) => {
    if (input.dryRun || !input.installOnMove) return false;
    if (!(await ctx.use(installDue(input, moved)))) return false;
    input.say(`The main clone moved to ${input.baseRef}; pnpm install runs in it.`);
    const failed = await ctx.use(installClone(input.exec, input.mainClone, input.limitMs));
    if (failed !== undefined) {
      input.say(`WARN pnpm install in the main clone failed (${failed}); ${INSTALL_FIX}`);
    }
    return failed === undefined;
  });
}

function staysOn(input: MoveInput, before: string | undefined): Op<boolean> {
  return op('main-install-stays')(async (ctx) => {
    if (input.staysOld !== true) return false;
    const target = await ctx.use(tried(input.git.revParse(input.baseRef)));
    const moved = { before, after: target.ok ? target.value : undefined };
    return ctx.use(changedBetween(input.git, moved, input.selfWatch ?? []));
  });
}

export function moveAndInstall(input: MoveInput): Op<MovedClone, Declined> {
  return op<{ errors: Declined }>('move-and-install')(async (ctx) => {
    const before = await ctx.use(headOf(input.git, input.mainClone));
    if (await ctx.use(staysOn(input, before))) {
      input.prompter.say(STAYS_LINE);
      return { before, after: before, newCode: false };
    }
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
    await ctx.use(installAfterMove({ ...input, say: input.prompter.say }, moved));
    const watched = input.selfWatch ?? [];
    const newCode =
      !input.dryRun &&
      watched.length > 0 &&
      (await ctx.use(changedBetween(input.git, moved, watched)));
    return { ...moved, newCode };
  });
}

export function moveAfterDrain(input: InstallInput): Op<void> {
  return op('move-after-drain')(async (ctx) => {
    const before = await ctx.use(headOf(input.git, input.mainClone));
    await ctx.use(moveAfterGo(input.git, input));
    const after = await ctx.use(headOf(input.git, input.mainClone));
    await ctx.use(installAfterMove(input, { before, after }));
  });
}

export function endMoveOf(
  moveTo: string | undefined,
  baseRef: string,
): Pick<InstallInput, 'baseRef' | 'limitMs' | 'always'> {
  return moveTo === undefined
    ? { baseRef }
    : { baseRef: moveTo, limitMs: RESUME_INSTALL_MS, always: true };
}

export function moveInputOf(
  deps: Pick<ContributeDeps, 'prompter' | 'git' | 'exec' | 'restart'>,
  start: { readonly flags: Flags; readonly config: DirectorConfig; readonly mainClone: string },
  repository: string,
): MoveInput {
  const { flags, config, mainClone } = start;
  const follows = config.base.follow && flags.pinnedBase !== true;
  return {
    dryRun: flags.dryRun,
    prompter: deps.prompter,
    git: deps.git(mainClone, repository, gitExtrasOf(config, undefined)),
    exec: deps.exec,
    mainClone,
    baseRef: flags.baseRef,
    restart: deps.restart > 0,
    installOnMove: config.base.installOnMove,
    ...(follows ? { selfWatch: watchedPaths(config) } : {}),
    staysOld: deps.restart > 0 && follows && config.base.selfUpdateStop === 'resume',
  };
}
