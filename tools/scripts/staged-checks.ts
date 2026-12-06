import path from 'node:path';
import process from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { runCaptured, runInherited } from './airlocks/hook-io.ts';
import { EXIT_FINDINGS, EXIT_SETUP } from './changed-lint-files.ts';
import { ScriptIoError } from './script-io-error.ts';
import { isFormattable, isLintTarget, partition, splitNul } from './staged-files.ts';
import type { StagedPartition } from './staged-files.ts';

export const STAGED_USAGE = 'usage: node tools/scripts/run-staged-checks.ts (no arguments)';
export const REPORT_PREFIX = 'staged-checks:';
export const EXIT_CLEAN = 0;
export const BIN_FOLDER = 'node_modules/.bin';
export const RSLINT_ARGS: readonly string[] = Object.freeze([
  '--conditions=@better-effect/source',
  'tools/scripts/run-rslint.ts',
  '--quiet',
  '--',
]);
export const FORMAT_ARGS: readonly string[] = Object.freeze([
  '--write',
  '--no-error-on-unmatched-pattern',
  '--',
]);
export const LINT_ARGS: readonly string[] = Object.freeze(['--deny-warnings', '--']);
export const DIFF_ARGS: readonly string[] = Object.freeze([
  'diff',
  '--name-only',
  '-z',
  '--no-renames',
]);
export const STAGED_FILTER: readonly string[] = Object.freeze(['--cached', '--diff-filter=ACMR']);
export const DELETED_FILTER: readonly string[] = Object.freeze(['--diff-filter=D']);

export type Environment = Readonly<Record<string, string | undefined>>;

export type ToolRun =
  | { readonly kind: 'done'; readonly status: number }
  | { readonly kind: 'missing'; readonly detail: string };

export type TextRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'rejected'; readonly status: number }
  | { readonly kind: 'missing'; readonly detail: string };

export interface Tools {
  readonly format: (files: readonly string[]) => Promise<ToolRun>;
  readonly formatText: (file: string, text: string) => Promise<TextRun>;
  readonly oxlint: (files: readonly string[]) => Promise<ToolRun>;
  readonly rslint: (files: readonly string[]) => Promise<ToolRun>;
}

interface Checkout {
  readonly root: string;
  readonly env: Environment;
  readonly tools: Tools;
}

function reasonOf(
  result: Exclude<Result<unknown, ScriptIoError>, { readonly kind: 'ok' }>,
): string {
  switch (result.kind) {
    case 'failure':
      return result.error.message;
    case 'defect':
      return String(result.defect);
    case 'aborted':
      return String(result.reason);
    default:
      return result satisfies never;
  }
}

async function toolRun(command: string, args: readonly string[], root: string): Promise<ToolRun> {
  const ended = await runInherited(command, args, { cwd: root });
  return ended.kind === 'ok'
    ? { kind: 'done', status: ended.value }
    : { kind: 'missing', detail: reasonOf(ended) };
}

export function defaultTools(root: string): Tools {
  const oxfmt = path.join(root, BIN_FOLDER, 'oxfmt');
  const oxlint = path.join(root, BIN_FOLDER, 'oxlint');
  return {
    format: async (files) => toolRun(oxfmt, [...FORMAT_ARGS, ...files], root),
    formatText: async (file, text) => {
      const ended = await runCaptured(oxfmt, [`--stdin-filepath=${file}`], {
        cwd: root,
        input: text,
      });
      if (ended.kind !== 'ok') return { kind: 'missing', detail: reasonOf(ended) };
      return ended.value.status === EXIT_CLEAN
        ? { kind: 'text', text: ended.value.output }
        : { kind: 'rejected', status: ended.value.status };
    },
    oxlint: async (files) => toolRun(oxlint, [...LINT_ARGS, ...files], root),
    rslint: async (files) => toolRun(process.execPath, [...RSLINT_ARGS, ...files], root),
  };
}

function report(message: string): void {
  console.error(`${REPORT_PREFIX} ${message}`);
}

function cannotStart(tool: string, detail: string): number {
  report(`${tool} cannot start (run: pnpm install): ${detail}`);
  return EXIT_SETUP;
}

async function gitOutput(
  { root, env }: Checkout,
  args: readonly string[],
): Promise<Result<string, ScriptIoError>> {
  const ended = await runCaptured('git', args, { cwd: root, env });
  if (ended.kind !== 'ok') return ended;
  if (ended.value.status === EXIT_CLEAN) return ok(ended.value.output);
  const message = `git ${args.join(' ')}: ended with status ${String(ended.value.status)}`;
  return { kind: 'failure', error: new ScriptIoError({ message }) };
}

async function select(checkout: Checkout): Promise<Result<StagedPartition, ScriptIoError>> {
  const [staged, unstaged, deleted] = await Promise.all([
    gitOutput(checkout, [...DIFF_ARGS, ...STAGED_FILTER]),
    gitOutput(checkout, DIFF_ARGS),
    gitOutput(checkout, [...DIFF_ARGS, ...DELETED_FILTER]),
  ]);
  if (staged.kind !== 'ok') return staged;
  if (unstaged.kind !== 'ok') return unstaged;
  if (deleted.kind !== 'ok') return deleted;
  const gone = new Set(splitNul(deleted.value));
  const present = splitNul(staged.value).filter((file) => !gone.has(file));
  return ok(partition(present, splitNul(unstaged.value)));
}

async function formatWhole(checkout: Checkout, files: readonly string[]): Promise<number> {
  if (files.length === 0) return EXIT_CLEAN;
  const formatted = await checkout.tools.format(files);
  if (formatted.kind === 'missing') return cannotStart('oxfmt', formatted.detail);
  const added = await gitOutput(checkout, ['--literal-pathspecs', 'add', '--', ...files]);
  if (added.kind !== 'ok') {
    report(reasonOf(added));
    return EXIT_SETUP;
  }
  return formatted.status === EXIT_CLEAN ? EXIT_CLEAN : EXIT_FINDINGS;
}

async function checkPartial(checkout: Checkout, file: string): Promise<number> {
  const indexed = await gitOutput(checkout, ['show', `:0:${file}`]);
  if (indexed.kind !== 'ok') {
    report(reasonOf(indexed));
    return EXIT_SETUP;
  }
  const formatted = await checkout.tools.formatText(file, indexed.value);
  if (formatted.kind === 'missing') return cannotStart('oxfmt', formatted.detail);
  if (formatted.kind === 'rejected') {
    report(`oxfmt cannot format the staged text of ${file} (status ${String(formatted.status)})`);
    return EXIT_FINDINGS;
  }
  if (formatted.text === indexed.value) return EXIT_CLEAN;
  report(
    `${file} is not formatted and is partly staged, so it was not rewritten (run: ${BIN_FOLDER}/oxfmt ${file}, restage, commit again)`,
  );
  return EXIT_FINDINGS;
}

async function formatStep(checkout: Checkout, files: StagedPartition): Promise<number> {
  let status = await formatWhole(checkout, files.whole.filter(isFormattable));
  for (const file of files.partial.filter(isFormattable)) {
    status = Math.max(status, await checkPartial(checkout, file));
  }
  return status;
}

async function lintStep({ tools }: Checkout, files: StagedPartition): Promise<number> {
  const targets = [...files.whole, ...files.partial].filter(isLintTarget);
  if (targets.length === 0) return EXIT_CLEAN;
  let status = EXIT_CLEAN;
  for (const [name, lint] of [
    ['oxlint', tools.oxlint],
    ['rslint', tools.rslint],
  ] as const) {
    const ended = await lint(targets);
    if (ended.kind === 'missing') status = cannotStart(name, ended.detail);
    else if (ended.status !== EXIT_CLEAN) status = Math.max(status, EXIT_FINDINGS);
  }
  return status;
}

export async function main(
  args: readonly string[],
  root: string,
  tools: Tools,
  env: Environment,
): Promise<number> {
  if (args.length > 0) {
    report(STAGED_USAGE);
    return EXIT_SETUP;
  }
  const checkout: Checkout = { root, env, tools };
  const files = await select(checkout);
  if (files.kind !== 'ok') {
    report(reasonOf(files));
    return EXIT_SETUP;
  }
  const formatted = await formatStep(checkout, files.value);
  return Math.max(formatted, await lintStep(checkout, files.value));
}
