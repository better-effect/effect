import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { readProcessDocs } from './files.ts';
import { checkProcessDocs } from './model.ts';

export const EXIT_PASS = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_USAGE = 2;
export const USAGE = 'usage: process-docs (no arguments)';
export const LINE_PREFIX = 'process-docs:';

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export function run(args: readonly string[], root: string): Outcome {
  if (args.length > 0) return { code: EXIT_USAGE, lines: [USAGE] };
  const docs = readProcessDocs(root);
  if (docs.kind !== 'ok') {
    return { code: EXIT_USAGE, lines: [`${LINE_PREFIX} ${errorMessage(causeOf(docs))}`] };
  }
  const failed = checkProcessDocs(docs.value).filter((check) => check.problems.length > 0);
  const count = failed.reduce((sum, check) => sum + check.problems.length, 0);
  return {
    code: count === 0 ? EXIT_PASS : EXIT_PROBLEMS,
    lines: [
      ...failed.flatMap((check) => [
        `${LINE_PREFIX} ${check.id}: ${check.title}`,
        ...check.problems.map((problem) => `  ${problem}`),
      ]),
      `${LINE_PREFIX} ${String(count)} problems`,
    ],
  };
}

export function main(args: readonly string[], root: string): number {
  const outcome = run(args, root);
  const print = outcome.code === EXIT_PASS ? console.log : console.error;
  print(outcome.lines.join('\n'));
  return outcome.code;
}
