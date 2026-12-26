import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import { DEFAULT_PLAN_BASE } from '@better-effect/zf-model';
import type { OrderInput, StateError } from '@better-effect/zf-model';
import type { Ran } from '@better-effect/zf-ports';
import { lastLines, writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import {
  baseCheckArgs,
  baseCheckLine,
  BASE_CHECK_FILE,
  CHANGED_LINT_FILE,
  ISSUE_FILE,
  LINT_ARGS,
  LINT_ASK,
  LINT_LINE,
  MEASURE_BASE,
  MEASURE_INDEX,
  notRunText,
  planFilesOf,
  reportText,
  sourceBaseCheckLine,
  sourceBaseCheckWords,
  UNPREPARED_WHY,
} from './measure-kit.ts';
import type { MeasureReport } from './measure-kit.ts';
import { ranIn, statusOf } from './measure-run.ts';
import { fromKit } from './order-kit.ts';
import { UNBUILT_TEXT } from './follow-up-text.ts';
import { publicDutyIn } from './public-packages.ts';
import { input } from './request-kinds.ts';
import { roomScratchOf, wantsPrepare } from './room-scratch.ts';
import { scratchOf } from './scratch-request.ts';
import type { ScratchContext, ScratchTarget } from './scratch-request.ts';
import { sameFilesInput } from './same-files.ts';
import { vocabularyMeasure } from './vocabulary-measure.ts';

export type Measured =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'measured'; readonly refs: readonly OrderInput[] };
interface Step {
  readonly text: string;
  readonly status: string;
}
type Stepped = { readonly kind: 'stopped' } | ({ readonly kind: 'done' } & Step);

const OUTPUT_LINES = 400;
const APPEND_SCRIPT = 'for f in "$@"; do printf "\\n" >> "$f"; done';

function outputOf(ran: Ran): string {
  return ran.kind === 'error'
    ? `not run: ${ran.text}`
    : lastLines(`${ran.output.stdout}${ran.output.stderr}`, OUTPUT_LINES);
}

function reportOf(line: string, cwd: string, ran: Ran, note?: string): string {
  const report: MeasureReport = {
    line,
    cwd,
    code: ran.kind === 'ran' ? ran.output.code : undefined,
    note,
    output: outputOf(ran),
  };
  return reportText(report);
}

interface SourceRun {
  readonly cwd: string;
  readonly issueFile: string;
  readonly issueText: string;
  readonly heavy?: boolean;
}

function sourceOf(context: ScratchContext, run: Pick<SourceRun, 'cwd' | 'issueFile'>) {
  return {
    command: context.planBase ?? DEFAULT_PLAN_BASE,
    mainClone: context.mainClone,
    cwd: run.cwd,
    file: run.issueFile,
  };
}

export function sourceBaseCheck(context: ScratchContext, run: SourceRun): Op<Ran> {
  const [program = 'node', ...words] = sourceBaseCheckWords(sourceOf(context, run));
  return op('measure-source-base-check')(async (ctx) => {
    const { kit } = context;
    const main =
      kit === undefined
        ? undefined
        : await ctx.use(attemptGit(context.git.revParse(MEASURE_BASE, context.mainClone)));
    const sha = main?.ok === true ? main.value : undefined;
    return ctx.use(
      fromKit(kit, {
        part: 'baseCheck',
        print: sha === undefined ? undefined : JSON.stringify([sha, run.issueText]),
        good: (ran) => ran.kind === 'ran' && !context.signal.aborted,
        make: ranIn(context, run.cwd, program, words, run.heavy),
      }),
    );
  });
}

function baseCheck(
  context: ScratchContext,
  place: { readonly cwd: string; readonly prepared: boolean },
  issue: { readonly file: string; readonly text: string },
): Op<Stepped> {
  const { cwd, prepared } = place;
  const run = { cwd, issueFile: issue.file, issueText: issue.text };
  const line = prepared ? baseCheckLine(issue.file) : sourceBaseCheckLine(sourceOf(context, run));
  const check = prepared
    ? ranIn(context, cwd, 'pnpm', baseCheckArgs(issue.file))
    : sourceBaseCheck(context, run);
  return op('measure-base-check')(async (ctx) => {
    const ran = await ctx.use(check);
    if (context.signal.aborted) return { kind: 'stopped' };
    return { kind: 'done', text: reportOf(line, cwd, ran), status: statusOf(ran) };
  });
}

function existing(context: ScratchContext, cwd: string, paths: readonly string[]): Op<string[]> {
  return op('measure-existing')(async (ctx) => {
    const kept: string[] = [];
    for (const path of paths) {
      const there = await ctx.use(
        recover(context.files.exists(`${cwd}/${path}`), { StateError: (): boolean => false }),
      );
      if (there) kept.push(path);
    }
    return kept;
  });
}

function restoredOf(
  context: ScratchContext,
  cwd: string,
  paths: readonly string[],
): Op<string | undefined> {
  return op('measure-restore')(async (ctx) => {
    const first = await ctx.use(attemptGit(context.git.restorePaths(cwd, paths)));
    if (first.ok) return undefined;
    const again = await ctx.use(attemptGit(context.git.restorePaths(cwd, paths)));
    return again.ok ? undefined : again.detail;
  });
}

function changedLint(
  context: ScratchContext,
  place: { readonly cwd: string; readonly prepared: boolean },
  issueText: string,
): Op<Stepped> {
  const { cwd } = place;
  return op('measure-changed-lint')(async (ctx) => {
    if (!place.prepared) {
      return {
        kind: 'done',
        text: `${notRunText(LINT_LINE, UNPREPARED_WHY)}${LINT_ASK}`,
        status: `not run: ${UNPREPARED_WHY}`,
      };
    }
    const named = planFilesOf(issueText);
    const paths = await ctx.use(existing(context, cwd, named));
    if (paths.length === 0) {
      const why =
        named.length === 0
          ? 'the How section of the plan names no existing file that the lint reads'
          : 'no file that the How section of the plan names exists at origin/main';
      return { kind: 'done', text: notRunText(LINT_LINE, why), status: `not run: ${why}` };
    }
    const appended = await ctx.use(
      ranIn(context, cwd, 'sh', ['-c', APPEND_SCRIPT, 'sh', ...paths]),
    );
    const appendFailed = appended.kind === 'error' || appended.output.code !== 0;
    const lint = appendFailed ? undefined : await ctx.use(ranIn(context, cwd, 'pnpm', LINT_ARGS));
    const restored = await ctx.use(restoredOf(context, cwd, paths));
    if (context.signal.aborted) return { kind: 'stopped' };
    const restoreNote =
      restored === undefined
        ? 'The empty lines are removed again.'
        : `The empty lines were not removed: ${restored}. Run git checkout on those files before you measure.`;
    const touched = `One empty line was added to each of these ${String(paths.length)} files: ${paths.join(', ')}. ${restoreNote}`;
    if (lint === undefined) {
      const why = `the empty lines were not added: ${statusOf(appended)}`;
      return {
        kind: 'done',
        text: `${notRunText(LINT_LINE, why)}${touched}\n`,
        status: `not run: ${why}`,
      };
    }
    return {
      kind: 'done',
      text: reportOf(LINT_LINE, cwd, lint, touched),
      status: statusOf(lint),
    };
  });
}

function builtOf(prepared: boolean): string {
  return prepared ? 'installed and built' : UNBUILT_TEXT;
}

interface ScratchFacts {
  readonly path: string | undefined;
  readonly prepared: boolean;
  readonly sha?: string | undefined;
}

function baseLineOf(sha: string | undefined): string {
  return sha === undefined
    ? ''
    : ` The commit of \`${MEASURE_BASE}\` is \`${sha}\`: write this sha in the \`Base:\` line of a plan.`;
}

function indexText(scratch: ScratchFacts, why: string, rows: readonly string[]): string {
  const head =
    scratch.path === undefined
      ? `No scratch worktree: ${why}. Ask for one with the request \`scratch-worktree\` when you need it.`
      : `Scratch worktree: \`${scratch.path}\`, detached at \`${MEASURE_BASE}\`, ${builtOf(scratch.prepared)}.${baseLineOf(scratch.sha)}`;
  return `# Measurements of the agent-director\n\n${head}\n\n${rows.join('\n')}\n`;
}

function filesOf(
  scratch: ScratchFacts,
  why: string,
  steps: { readonly base: Step; readonly lint: Step; readonly duty: readonly string[] },
): readonly InputFile[] {
  const place =
    scratch.path === undefined
      ? `No scratch worktree (${why}).`
      : `The scratch worktree is \`${scratch.path}\`, detached at \`${MEASURE_BASE}\`, ${builtOf(scratch.prepared)}.`;
  return [
    input(
      MEASURE_INDEX,
      `${place} It lists the measurements that the agent-director ran before your order and their status.`,
      indexText(scratch, why, [
        `- \`inputs/${BASE_CHECK_FILE}\`: ${steps.base.status}`,
        `- \`inputs/${CHANGED_LINT_FILE}\`: ${steps.lint.status}`,
        ...steps.duty,
      ]),
    ),
    input(
      BASE_CHECK_FILE,
      'The plan-base check on the saved body of the issue: its command line, its exit code and its output.',
      steps.base.text,
    ),
    input(
      CHANGED_LINT_FILE,
      'The changed-lint check with one empty line added to each existing file that the How section of the plan names: its command line, its exit code and its output.',
      steps.lint.text,
    ),
  ];
}

function skipped(why: string, issueFile: string): { readonly base: Step; readonly lint: Step } {
  const status = `not run: ${why}`;
  return {
    base: { text: notRunText(baseCheckLine(issueFile), why), status },
    lint: { text: notRunText(LINT_LINE, why), status },
  };
}

function preparedOf(
  context: ScratchContext,
  target: ScratchTarget,
  info: { readonly prepared: boolean } | undefined,
): boolean {
  return info?.prepared === true || wantsPrepare(context, target.state);
}

function extrasOf(
  context: ScratchContext,
  target: ScratchTarget,
  place: { readonly cwd: string | undefined; readonly prepared: boolean },
  issueText: string,
): Op<{ readonly rows: readonly string[]; readonly files: readonly InputFile[] }> {
  return op('measure-extras')(async (ctx) => {
    const names = await ctx.use(vocabularyMeasure(context, place, issueText));
    const tree = place.cwd ?? context.mainClone;
    const own = { issue: target.issue, body: issueText };
    const same = await ctx.use(sameFilesInput(context, tree, own));
    const duty = await ctx.use(publicDutyIn(context, tree, issueText));
    return { rows: [...names.rows, ...duty], files: [...names.files, ...same] };
  });
}

export function measureInputs(
  context: ScratchContext,
  target: ScratchTarget,
  written: readonly InputFile[],
): Op<Measured, StateError> {
  const issueFile = `${target.runDir}/inputs/${ISSUE_FILE}`;
  const issueText = written.find((item) => item.name === ISSUE_FILE)?.text ?? '';
  return op<{ errors: StateError }>('measure-inputs')(async (ctx) => {
    const { slot } = target;
    const scratch = await ctx.use(
      slot === undefined
        ? scratchOf(context, target, MEASURE_BASE)
        : roomScratchOf(context, { ...target, slot }),
    );
    if (scratch.stopped) return { kind: 'stopped' };
    const path = scratch.info?.path;
    const prepared = preparedOf(context, target, scratch.info);
    const why = scratch.failed[0] ?? 'no scratch worktree';
    let steps = skipped(`no scratch worktree: ${why}`, issueFile);
    if (path !== undefined) {
      const base = await ctx.use(
        baseCheck(context, { cwd: path, prepared }, { file: issueFile, text: issueText }),
      );
      if (base.kind === 'stopped') return { kind: 'stopped' };
      const lint = await ctx.use(changedLint(context, { cwd: path, prepared }, issueText));
      if (lint.kind === 'stopped') return { kind: 'stopped' };
      steps = { base, lint };
    }
    const extra = await ctx.use(extrasOf(context, target, { cwd: path, prepared }, issueText));
    if (context.signal.aborted) return { kind: 'stopped' };
    const scratched = { path, prepared, sha: scratch.info?.sha };
    const list = [...filesOf(scratched, why, { ...steps, duty: extra.rows }), ...extra.files];
    const refs = await ctx.use(writeInputs(context.files, target.runDir, list));
    return { kind: 'measured', refs };
  });
}
