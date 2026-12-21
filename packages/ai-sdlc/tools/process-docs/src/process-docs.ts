import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { readProcessDocs } from './files.ts';
import { LAYOUT_USAGE, layoutArgs } from './layout-args.ts';
import { checkProcessDocs, placesOf } from './model.ts';

export const EXIT_PASS = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_USAGE = 2;
export const USAGE = `usage: process-docs ${LAYOUT_USAGE}`;
export const LINE_PREFIX = 'process-docs:';

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export function run(args: readonly string[], root: string): Outcome {
  const parsed = layoutArgs(args);
  if (parsed === undefined || parsed.rest.length > 0) return { code: EXIT_USAGE, lines: [USAGE] };
  const { layout } = parsed;
  const docs = readProcessDocs(root, layout);
  if (docs.kind !== 'ok') {
    return { code: EXIT_USAGE, lines: [`${LINE_PREFIX} ${errorMessage(causeOf(docs))}`] };
  }
  const failed = checkProcessDocs(docs.value, placesOf(layout)).filter(
    (check) => check.problems.length > 0,
  );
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
