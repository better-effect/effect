import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GRAPH_FILE } from '@better-effect/zf-gates';
import type {
  GitError,
  SessionCheckAsk,
  SessionCheckVerdict,
  StateError,
} from '@better-effect/zf-model';
import type { ExecOutput } from '@better-effect/zf-ports';
import { lastLines } from './inputs.ts';
import {
  OXLINT_CONFIG,
  REBASED_OXLINT_CONFIG,
  CHANGED_LINT_PROJECT,
  changedLintSteps,
  isChangedLint,
  rebasedOxlintConfig,
  stepsOfLines,
  targetLinesOf,
} from './session-check-tools.ts';
import type { CheckStep } from './session-check-tools.ts';
import { runEnv } from './spec-run.ts';
import type { SpecContext } from './spec-run.ts';
import { TARGET_OUTPUT_LINES, listedProjects } from './target-run.ts';

const STATUS_WIDTH = 3;
const STEERING: Readonly<RegExp> = Object.freeze(
  /^(?:(?:package|project|nx)\.json|tsconfig(?:\..+)?\.json|\.nxignore|\.npmrc|pnpm-(?:workspace|lock)\.yaml|\.pnpmfile\..+|\.oxlintrc\.jsonc?|(?:eslint|oxlint)\.config\..+|.*\.env(?:\..+)?)$/iu,
);

export interface SessionCheckContext extends SpecContext {
  readonly droppedText: string;
  readonly changes: (tree: string) => Op<string, GitError>;
  readonly gitDir: (tree: string) => Op<string | undefined, GitError>;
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

type Planned =
  | { readonly kind: 'steps'; readonly steps: readonly CheckStep[] }
  | { readonly kind: 'end'; readonly end: SessionCheckRun };

function ended(verdict: SessionCheckVerdict, text: string): Planned {
  return { kind: 'end', end: notStarted(verdict, text) };
}

function textIn(context: SessionCheckContext, file: string): Op<string | undefined> {
  return op('session-check-text')(async (ctx) => {
    const read = await ctx.use(settle(context.files.readText(`${context.mainClone}/${file}`)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

interface Target {
  readonly project: string;
  readonly target: string;
  readonly stepsOf: (lines: readonly string[]) => readonly CheckStep[] | undefined;
}

function targetSteps(context: SessionCheckContext, wanted: Target): Op<Planned> {
  return op('session-check-target')(async (ctx) => {
    const { mainClone } = context;
    const { project, target } = wanted;
    let lines = targetLinesOf(await ctx.use(textIn(context, GRAPH_FILE)), project, target);
    if (lines === undefined) {
      if ((await ctx.use(listedProjects(context, mainClone))) === undefined) {
        return ended('not-run', 'the list of the Nx projects cannot be read');
      }
      lines = targetLinesOf(await ctx.use(textIn(context, GRAPH_FILE)), project, target);
    }
    if (lines === undefined) return ended('refused', `Nx has no project ${project}`);
    const steps = wanted.stepsOf(lines);
    return steps === undefined
      ? ended('refused', `the ${target} of ${project} has no session check: the gates check it`)
      : { kind: 'steps', steps };
  });
}

function plannedSteps(
  context: SessionCheckContext,
  tree: string,
  ask: SessionCheckAsk,
): Op<Planned> {
  return op('session-check-plan')(async (ctx) => {
    const status = await ctx.use(settle(context.changes(tree)));
    if (status.kind !== 'ok') {
      return ended('not-run', 'the state of the worktree cannot be read');
    }
    if (steeringFilesOf(status.value).length > 0) {
      return ended(
        'refused',
        'your change touches a file that decides what a check runs or writes, such as project.json, package.json, a tsconfig or a lint config. Send the change: the gates check it',
      );
    }
    const { mainClone } = context;
    const { project, target } = ask;
    if (project !== undefined && !isChangedLint(ask)) {
      const stepsOf: Target['stepsOf'] = (lines) => stepsOfLines(mainClone, lines);
      return ctx.use(targetSteps(context, { project, target, stepsOf }));
    }
    const found = await ctx.use(settle(context.gitDir(tree)));
    const gitDir = found.kind === 'ok' ? found.value : undefined;
    if (gitDir === undefined) {
      return ended('not-run', 'the git folder of the worktree cannot be read');
    }
    return ctx.use(
      targetSteps(context, {
        project: CHANGED_LINT_PROJECT,
        target,
        stepsOf: (lines) => changedLintSteps(mainClone, gitDir, lines),
      }),
    );
  });
}

function writeOxlintConfig(context: SessionCheckContext): Op<boolean, StateError> {
  return op<{ errors: StateError }>('session-check-oxlint-config')(async (ctx) => {
    const { mainClone } = context;
    const config = rebasedOxlintConfig(await ctx.use(textIn(context, OXLINT_CONFIG)), mainClone);
    if (config === undefined) return false;
    await ctx.use(context.files.writeText(`${mainClone}/${REBASED_OXLINT_CONFIG}`, config));
    return true;
  });
}

function runStep(
  context: SessionCheckContext,
  tree: string,
  step: CheckStep,
): Op<ExecOutput | SessionCheckRun> {
  return op('session-check-step')(async (ctx) => {
    if (step.oxlint) {
      const written = await ctx.use(settle(writeOxlintConfig(context)));
      if (written.kind !== 'ok' || !written.value) {
        return notStarted('not-run', 'the lint config of the main clone cannot be read');
      }
    }
    const ran = await ctx.use(
      settle(
        context.exec({
          command: 'node',
          args: step.args,
          cwd: tree,
          env: { ...runEnv(context), NX_LOAD_DOT_ENV_FILES: 'false', NX_SKIP_NX_CACHE: 'true' },
          timeout: step.limitMs,
          abort: context.signal,
          heavy: true,
        }),
      ),
    );
    if (ran.kind === 'ok') return ran.value;
    if (ran.kind !== 'failure') return notStarted('not-run', 'the check could not run');
    if (ran.error.message === context.droppedText)
      return notStarted('busy', 'no lane was free in time');
    return ran.error.reason === 'timeout'
      ? notStarted('time-limit', 'the check did not end in time')
      : notStarted('not-run', 'the check could not run');
  });
}

export function runSessionCheck(
  context: SessionCheckContext,
  tree: string,
  ask: SessionCheckAsk,
): Op<SessionCheckRun> {
  return op('session-check-run')(async (ctx) => {
    const planned = await ctx.use(plannedSteps(context, tree, ask));
    if (planned.kind === 'end') return planned.end;
    const logs: string[] = [];
    let failed = 0;
    for (const step of planned.steps) {
      const ran = await ctx.use(runStep(context, tree, step));
      if ('verdict' in ran) {
        if (failed === 0) return ran;
        break;
      }
      if (failed === 0) failed = ran.code;
      logs.push(
        [
          `$ node ${step.args.join(' ')}`,
          `cwd: ${tree}`,
          `exit code: ${String(ran.code)}`,
          '',
          lastLines(`${ran.stdout}${ran.stderr}`, TARGET_OUTPUT_LINES),
          '',
        ].join('\n'),
      );
    }
    const log = logs.join('\n');
    return failed === 0
      ? { verdict: 'pass', text: 'no finding', log }
      : { verdict: 'fail', text: `exit code ${String(failed)}: read the log`, log };
  });
}
