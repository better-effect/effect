import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import { checkSequence, tableOf } from '@better-effect/zf-effects';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { isWorkOrder, readResult, RUNNER_FILE_MAX } from '@better-effect/zf-work-order';
import type { ResultProblem } from '@better-effect/zf-work-order';

export const CHECK_RESULT_USAGE =
  'usage: pnpm check-result <absolute path of the result file in the run folder>';
const EXIT_OK = 0;
const EXIT_PROBLEMS = 1;
const EXIT_USAGE = 2;
const NOT_CHECKED =
  'not checked here: the fields of marker lines, the targets of effects, the push and the gates. The runner checks them with the facts of the tracker and of the worktree.';

export interface CheckReport {
  readonly code: number;
  readonly lines: readonly string[];
}
export type CheckArgs =
  | { readonly kind: 'file'; readonly file: string }
  | { readonly kind: 'usage'; readonly text: string };

export function checkResultArgs(args: readonly string[]): CheckArgs {
  const [file, ...rest] = args;
  return file === undefined || file === '' || file.startsWith('-') || rest.length > 0
    ? { kind: 'usage', text: CHECK_RESULT_USAGE }
    : { kind: 'file', file };
}

function stop(reason: string): CheckReport {
  return { code: EXIT_USAGE, lines: [`check-result: ${reason}`] };
}

function problemLines(problems: readonly ResultProblem[]): CheckReport {
  const count = problems.length;
  return {
    code: EXIT_PROBLEMS,
    lines: [
      `check-result: ${String(count)} problem${count === 1 ? '' : 's'}`,
      ...problems.map(
        (problem) => `- ${problem.path === '' ? 'file' : problem.path}: ${problem.message}`,
      ),
    ],
  };
}

function orderOf(
  files: Pick<RunFolderPort, 'readSafe'>,
  runDir: string,
): Op<WorkOrder | undefined, StateError> {
  return op<{ errors: StateError }>('check-result-order')(async (ctx) => {
    const read = await ctx.use(files.readSafe(runDir, RUN_FILES.order, RUNNER_FILE_MAX));
    if (read.kind !== 'text') return undefined;
    const parsed = parseJson(read.text);
    return parsed.kind === 'ok' && isWorkOrder(parsed.value) ? parsed.value : undefined;
  });
}

export function checkResultFile(
  files: Pick<RunFolderPort, 'readSafe'>,
  file: string,
): Op<CheckReport, StateError> {
  return op<{ errors: StateError }>('check-result')(async (ctx) => {
    if (!path.isAbsolute(file)) return stop('give an absolute path of the result file');
    const runDir = path.dirname(file);
    const order = await ctx.use(orderOf(files, runDir));
    if (order === undefined) {
      return stop(`${RUN_FILES.order} is missing or unreadable beside the file: ${runDir}`);
    }
    const read = await ctx.use(
      readResult(files, {
        runId: order.runId,
        state: order.state,
        issue: order.issue.number,
        vendor: order.vendor,
        runDir,
        name: path.basename(file),
        allowed: order.allowedEffects,
        done: [],
        pickPosted: false,
        prefixes: [order.mainClone, ...(order.worktree === null ? [] : [order.worktree.path])],
      }),
    );
    if (read.kind === 'missing') return stop(`no such file: ${file}`);
    if (read.kind === 'invalid') return problemLines(read.problems);
    const problems = checkSequence(read.result.effects, tableOf(), read.result, order.state, 0);
    return problems.length > 0
      ? problemLines(problems)
      : { code: EXIT_OK, lines: ['check-result: ok', NOT_CHECKED] };
  });
}
