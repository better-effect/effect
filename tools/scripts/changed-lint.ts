import { existsSync, writeSync } from 'node:fs';
import path from 'node:path';
import process, { argv, cwd, env } from 'node:process';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import local from '../lint-local/plugin.ts';
import { DEFAULT_BASE, EXIT_FINDINGS, EXIT_SETUP, changedFiles } from './changed-lint-files.ts';
import { publicExportsOf } from './changed-lint-public.ts';
import { REPO_BORROWED, RULE_HINTS, fullSet, promiseAsyncSet } from './changed-lint-rules.ts';
import type { BorrowedEntry } from './changed-lint-rules.ts';

const NAME = 'changed-lint';
const NOT_ENFORCED = `${NAME}: not enforced until packages/kernel is on the base (DL-224)`;
const BASE_FLAG = '--base';
const USAGE = `${NAME}: usage: node tools/scripts/changed-lint.ts [${BASE_FLAG} <ref>]`;
const CONFIG_FILE = 'eslint.config.ts';
const LINT_ENTRY = path.resolve(import.meta.dirname, '../../packages/lint/src/index.ts');

interface LintEntry {
  readonly plugin: ESLint.Plugin;
  readonly borrowed: {
    readonly recommended: readonly BorrowedEntry[];
    readonly typed: readonly BorrowedEntry[];
  };
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function refuse(reason: string): number {
  process.stderr.write(`${NAME}: ${reason}; nothing was linted\n`);
  return EXIT_SETUP;
}

function baseOf(args: readonly string[]): string | undefined {
  if (args.length === 0) return DEFAULT_BASE;
  const [flag, ref, ...rest] = args;
  if (flag !== BASE_FLAG || ref === undefined || rest.length > 0) return undefined;
  return ref.startsWith('-') ? undefined : ref;
}

async function load(file: string): Promise<unknown> {
  const report = (status: number): void => {
    writeSync(process.stderr.fd, `${NAME}: ${file} did not load; nothing was linted\n`);
    if (status === 0) process.exitCode = EXIT_SETUP;
  };
  process.once('exit', report);
  const loaded: unknown = await import(pathToFileURL(file).href);
  process.off('exit', report);
  return loaded;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isConfigList(value: unknown): value is readonly Linter.Config[] {
  return Array.isArray(value) && value.every(isRecord);
}

function isBorrowedList(value: unknown): value is readonly BorrowedEntry[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        isRecord(entry) && typeof entry['id'] === 'string' && Array.isArray(entry['options']),
    )
  );
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value) && isRecord(value['rules']);
}

function isLintEntry(value: unknown): value is LintEntry {
  if (!isRecord(value)) return false;
  const { plugin, borrowed } = value;
  if (!isPlugin(plugin) || !isRecord(borrowed)) return false;
  return isBorrowedList(borrowed['recommended']) && isBorrowedList(borrowed['typed']);
}

function position({ line = 0, column = 0 }: Partial<Linter.LintMessage>): string {
  return `${String(line)}:${String(column)}`;
}

function report(root: string, results: readonly ESLint.LintResult[]): readonly string[] {
  return results.flatMap(({ filePath, messages }) => {
    const file = path.relative(root, filePath);
    return messages.map((found) => {
      const text = found.message.replaceAll(/\s*\n\s*/g, ' ');
      const hint = found.ruleId === null ? undefined : RULE_HINTS[found.ruleId];
      const line = `${file}:${position(found)} ${found.ruleId ?? 'parse'} ${text}`;
      return hint === undefined ? line : `${line} ${hint}`;
    });
  });
}

async function lint(root: string, files: readonly string[]): Promise<number> {
  const configFile = path.join(root, CONFIG_FILE);
  if (!existsSync(configFile)) return refuse(`${configFile} is missing`);
  const base: unknown = Reflect.get(Object(await load(configFile)), 'default');
  if (!isConfigList(base)) return refuse(`${configFile} has no config array as its default export`);
  const entry = await load(LINT_ENTRY);
  if (!isLintEntry(entry) || !isPlugin(local))
    return refuse(`the rule plugins of ${LINT_ENTRY} and tools/lint-local cannot be read`);
  const { plugin, borrowed } = entry;
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      ...base,
      ...fullSet({
        ours: plugin,
        local,
        borrowed: [...borrowed.recommended, ...borrowed.typed, ...REPO_BORROWED],
        publicExports: publicExportsOf(root),
      }),
      ...promiseAsyncSet(),
    ],
  });
  const findings = report(root, await eslint.lintFiles([...files]));
  for (const finding of findings) say(finding);
  say(`${NAME}: ${String(files.length)} files, ${String(findings.length)} findings`);
  return findings.length === 0 ? 0 : EXIT_FINDINGS;
}

async function main(args: readonly string[], root: string): Promise<number> {
  const base = baseOf(args);
  if (base === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT_SETUP;
  }
  const changed = changedFiles(root, base, env);
  if (!changed.ok) return refuse(changed.reason);
  if (!changed.enforced) {
    say(NOT_ENFORCED);
    return 0;
  }
  if (changed.files.length > 0) return lint(root, changed.files);
  say(`${NAME}: 0 files`);
  return 0;
}

process.exitCode = await main(argv.slice(2), cwd());
