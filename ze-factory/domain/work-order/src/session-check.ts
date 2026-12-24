import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHANGED_LINT_CHECK } from '@better-effect/zf-model';
import type { GitError, SessionCheckAsk, SessionCheckVerdict } from '@better-effect/zf-model';
import { lastLines } from './inputs.ts';
import { LINT_ARGS } from './measure-kit.ts';
import { runEnv } from './spec-run.ts';
import type { SpecContext } from './spec-run.ts';
import { TARGET_OUTPUT_LINES, inGraph, listedProjects } from './target-run.ts';

export const SESSION_CHECK_LIMIT_MS = 300_000;
const STATUS_WIDTH = 3;
const STEERING: Readonly<RegExp> = Object.freeze(
  /^(?:(?:package|project|nx)\.json|\.nxignore|\.npmrc|pnpm-(?:workspace|lock)\.yaml|\.pnpmfile\..+|\.oxlintrc\.jsonc?|(?:eslint|oxlint)\.config\..+|.*\.env(?:\..+)?)$/iu,
);

export interface SessionCheckContext extends SpecContext {
  readonly droppedText: string;
  readonly changes: (tree: string) => Op<string, GitError>;
}
export interface SessionCheckRun {
  readonly verdict: SessionCheckVerdict;
  readonly text: string;
  readonly log: string | undefined;
}

export function steeringFilesOf(status: string): readonly string[] {
  const names = status
    .split('\0')
    .filter((entry) => entry !== '')
    .flatMap((entry) => [entry, entry.slice(STATUS_WIDTH)]);
  return [...new Set(names.filter((name) => STEERING.test(name.slice(name.lastIndexOf('/') + 1))))];
}

function notStarted(verdict: SessionCheckVerdict, text: string): SessionCheckRun {
  return { verdict, text, log: undefined };
}

function argsOf(ask: SessionCheckAsk): readonly string[] {
  return ask.target === CHANGED_LINT_CHECK || ask.project === undefined
    ? LINT_ARGS
    : ['nx', 'run', `${ask.project}:${ask.target}`, '--output-style=static'];
}

function refusalOf(
  context: SessionCheckContext,
  tree: string,
  ask: SessionCheckAsk,
): Op<SessionCheckRun | undefined> {
  return op('session-check-refusal')(async (ctx) => {
    const status = await ctx.use(settle(context.changes(tree)));
    if (status.kind !== 'ok') {
      return notStarted('not-run', 'the state of the worktree cannot be read');
    }
    const steering = steeringFilesOf(status.value);
    if (steering.length > 0) {
      return notStarted(
        'refused',
        'your change touches a file that decides which command runs, such as project.json, package.json or a lint config. Send the change: the gates check it',
      );
    }
    if (ask.project === undefined || (await ctx.use(inGraph(context, tree, ask.project)))) {
      return undefined;
    }
    const projects = await ctx.use(listedProjects(context, tree));
    if (projects === undefined) {
      return notStarted('not-run', 'the list of the Nx projects cannot be read');
    }
    return projects.includes(ask.project)
      ? undefined
      : notStarted('refused', `Nx has no project ${ask.project}`);
  });
}

export function runSessionCheck(
  context: SessionCheckContext,
  tree: string,
  ask: SessionCheckAsk,
): Op<SessionCheckRun> {
  return op('session-check-run')(async (ctx) => {
    const refusal = await ctx.use(refusalOf(context, tree, ask));
    if (refusal !== undefined) return refusal;
    const args = argsOf(ask);
    const ran = await ctx.use(
      settle(
        context.exec({
          command: 'pnpm',
          args,
          cwd: tree,
          env: { ...runEnv(context), NX_LOAD_DOT_ENV_FILES: 'false', NX_SKIP_NX_CACHE: 'true' },
          timeout: SESSION_CHECK_LIMIT_MS,
          abort: context.signal,
          heavy: true,
        }),
      ),
    );
    if (ran.kind === 'failure') {
      if (ran.error.message === context.droppedText)
        return notStarted('busy', 'no lane was free in time');
      return ran.error.reason === 'timeout'
        ? notStarted('time-limit', 'the check did not end in time')
        : notStarted('not-run', 'the check could not run');
    }
    if (ran.kind !== 'ok') return notStarted('not-run', 'the check could not run');
    const { code, stdout, stderr } = ran.value;
    const log = [
      `$ pnpm ${args.join(' ')}`,
      `cwd: ${tree}`,
      `exit code: ${String(code)}`,
      '',
      lastLines(`${stdout}${stderr}`, TARGET_OUTPUT_LINES),
    ].join('\n');
    return code === 0
      ? { verdict: 'pass', text: 'no finding', log: `${log}\n` }
      : { verdict: 'fail', text: `exit code ${String(code)}: read the log`, log: `${log}\n` };
  });
}
