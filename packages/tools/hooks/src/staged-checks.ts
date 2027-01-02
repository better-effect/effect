import path from 'node:path';
import { causeOf, ok, panic, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { runCapturedOp, runInheritedOp } from './airlocks/hook-io.ts';
import {
  EXIT_CLEAN,
  EXIT_FINDINGS,
  EXIT_SETUP,
} from '@better-effect/tools-changed-files/exit-codes';
import type { HookSettings } from './settings.ts';
import { readText } from '@better-effect/tools-io';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { isFormattable, isLintTarget, partition, splitNul } from './staged-files.ts';
import type { StagedPartition } from './staged-files.ts';

export const STAGED_USAGE = 'usage: node staged.ts --config <file> (no other arguments)';
export const REPORT_PREFIX = 'staged-checks:';
export const ESLINT_ARGS: readonly string[] = Object.freeze([
  '--max-warnings',
  '0',
  '--no-warn-ignored',
  '--',
]);
export const FORMAT_ARGS: readonly string[] = Object.freeze([
  '--write',
  '--no-error-on-unmatched-pattern',
  '--',
]);
export function oxlintArgs(config: string): readonly string[] {
  return ['--deny-warnings', '-c', config, '--'];
}
export const DIFF_ARGS: readonly string[] = Object.freeze([
  'diff',
  '--name-only',
  '-z',
  '--no-renames',
]);
export const STAGED_FILTER: readonly string[] = Object.freeze(['--cached', '--diff-filter=ACMR']);
export const MERGE_PROBE: readonly string[] = Object.freeze([
  'rev-parse',
  '-q',
  '--verify',
  'MERGE_HEAD',
]);
export const DELETED_FILTER: readonly string[] = Object.freeze(['--diff-filter=D']);

export interface Selection {
  readonly files: StagedPartition;
  readonly lint: ReadonlySet<string> | undefined;
}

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
  readonly eslint: (files: readonly string[]) => Promise<ToolRun>;
}

export type StagedSettings = Pick<HookSettings, 'binFolder' | 'lintScope'>;

interface Checkout {
  readonly root: string;
  readonly env: Environment;
  readonly tools: Tools;
  readonly settings: StagedSettings;
}

export function toolRunOf(ended: Result<number, ScriptIoError>): ToolRun {
  if (ended.kind === 'ok') return { kind: 'done', status: ended.value };
  if (ended.kind === 'failure') return { kind: 'missing', detail: ended.error.message };
  return panic(causeOf(ended));
}

async function toolRun(command: string, args: readonly string[], root: string): Promise<ToolRun> {
  return toolRunOf(await run(runInheritedOp(command, args, { cwd: root })));
}

export function defaultTools(root: string, binFolder: string, oxlintConfig: string): Tools {
  const oxfmt = path.join(root, binFolder, 'oxfmt');
  const oxlint = path.join(root, binFolder, 'oxlint');
  const eslint = path.join(root, binFolder, 'eslint');
  return {
    format: async (files) => toolRun(oxfmt, [...FORMAT_ARGS, ...files], root),
    formatText: async (file, text) => {
      const ended = await run(
        runCapturedOp(oxfmt, [`--stdin-filepath=${file}`], { cwd: root, input: text }),
      );
      if (ended.kind === 'failure') return { kind: 'missing', detail: ended.error.message };
      if (ended.kind !== 'ok') return panic(causeOf(ended));
      return ended.value.status === EXIT_CLEAN
        ? { kind: 'text', text: ended.value.output }
        : { kind: 'rejected', status: ended.value.status };
    },
    oxlint: async (files) => toolRun(oxlint, [...oxlintArgs(oxlintConfig), ...files], root),
    eslint: async (files) => toolRun(eslint, [...ESLINT_ARGS, ...files], root),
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
  const ended = await run(runCapturedOp('git', args, { cwd: root, env }));
  if (ended.kind === 'failure') return ended;
  if (ended.kind !== 'ok') return panic(causeOf(ended));
  if (ended.value.status === EXIT_CLEAN) return ok(ended.value.output);
  const message = `git ${args.join(' ')}: ended with status ${String(ended.value.status)}`;
  return { kind: 'failure', error: new ScriptIoError({ message }) };
}

async function mergeChanges(
  checkout: Checkout,
): Promise<Result<ReadonlySet<string> | undefined, ScriptIoError>> {
  const merging = await gitOutput(checkout, MERGE_PROBE);
  if (merging.kind !== 'ok') return ok(undefined);
  const changed = await gitOutput(checkout, [...DIFF_ARGS, ...STAGED_FILTER, 'MERGE_HEAD']);
  return changed.kind === 'ok' ? ok(new Set(splitNul(changed.value))) : changed;
}

async function select(checkout: Checkout): Promise<Result<Selection, ScriptIoError>> {
  const [staged, unstaged, deleted] = await Promise.all([
    gitOutput(checkout, [...DIFF_ARGS, ...STAGED_FILTER]),
    gitOutput(checkout, DIFF_ARGS),
    gitOutput(checkout, [...DIFF_ARGS, ...DELETED_FILTER]),
  ]);
  if (staged.kind !== 'ok') return staged;
  if (unstaged.kind !== 'ok') return unstaged;
  if (deleted.kind !== 'ok') return deleted;
  const lint = await mergeChanges(checkout);
  if (lint.kind !== 'ok') return lint;
  const gone = new Set(splitNul(deleted.value));
  const present = splitNul(staged.value).filter((file) => !gone.has(file));
  return ok({ files: partition(present, splitNul(unstaged.value)), lint: lint.value });
}

async function formatWhole(checkout: Checkout, files: readonly string[]): Promise<number> {
  if (files.length === 0) return EXIT_CLEAN;
  const formatted = await checkout.tools.format(files);
  if (formatted.kind === 'missing') return cannotStart('oxfmt', formatted.detail);
  const added = await gitOutput(checkout, ['--literal-pathspecs', 'add', '--', ...files]);
  if (added.kind !== 'ok') {
    report(outcomeMessage(added));
    return EXIT_SETUP;
  }
  return formatted.status === EXIT_CLEAN ? EXIT_CLEAN : EXIT_FINDINGS;
}

function holdsText(file: string, text: string): boolean {
  const read = readText(file);
  return read.kind === 'ok' && read.value === text;
}

async function checkPartial(checkout: Checkout, file: string): Promise<number> {
  const indexed = await gitOutput(checkout, ['show', `:0:${file}`]);
  if (indexed.kind !== 'ok') {
    report(outcomeMessage(indexed));
    return EXIT_SETUP;
  }
  const formatted = await checkout.tools.formatText(file, indexed.value);
  if (formatted.kind === 'missing') return cannotStart('oxfmt', formatted.detail);
  if (formatted.kind === 'rejected') {
    report(`oxfmt cannot format the staged text of ${file} (status ${String(formatted.status)})`);
    return EXIT_FINDINGS;
  }
  if (formatted.text === indexed.value) return EXIT_CLEAN;
  if (holdsText(path.join(checkout.root, file), formatted.text)) {
    report(
      `${file} is committed unformatted, because the working tree holds the output of the formatter (next: stage ${file} and commit it with the trailer Formatter-only: true)`,
    );
    return EXIT_CLEAN;
  }
  report(
    `${file} is not formatted and is partly staged, so it was not rewritten (run: ${checkout.settings.binFolder}/oxfmt ${file}, restage, commit again)`,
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

async function lintStep({ tools, settings }: Checkout, picked: Selection): Promise<number> {
  const { files, lint } = picked;
  const targets = [...files.whole, ...files.partial].filter(
    (file) => isLintTarget(file, settings.lintScope) && (lint === undefined || lint.has(file)),
  );
  if (targets.length === 0) return EXIT_CLEAN;
  let status = EXIT_CLEAN;
  for (const [name, runLint] of [
    ['oxlint', tools.oxlint],
    ['eslint', tools.eslint],
  ] as const) {
    const ended = await runLint(targets);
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
  settings: StagedSettings,
): Promise<number> {
  if (args.length > 0) {
    report(STAGED_USAGE);
    return EXIT_SETUP;
  }
  const checkout: Checkout = { root, env, tools, settings };
  const files = await select(checkout);
  if (files.kind !== 'ok') {
    report(outcomeMessage(files));
    return EXIT_SETUP;
  }
  const formatted = await formatStep(checkout, files.value.files);
  return Math.max(formatted, await lintStep(checkout, files.value));
}
