/**
 * Lists every module-level value of the packages that is not immutable (QG-04.2, owner decision
 * Q24). A report only: findings never fail it. Run it with `pnpm nx run tools:module-state`.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import localPlugin from '../lint-local/plugin.ts';

/** The sources the report reads, from the root. */
export const MODULE_STATE_GLOB = 'packages/*/src/**/*.ts';

/**
 * Files below those sources that hold no state of a published package. The `test` folders are the
 * ones below `src`: `packages/test` is a published package and stays in the report.
 */
export const MODULE_STATE_IGNORES: readonly string[] = Object.freeze([
  '**/*.spec.ts',
  '**/*.d.ts',
  'packages/*/src/**/test/**',
]);

/** The one rule whose messages are findings. */
export const MODULE_STATE_RULE = 'local/no-module-state';

/** The root the report reads without `--root`: the folder it runs in. */
export const DEFAULT_ROOT = '.';

/** Exit code of a run that read every source, with or without findings. */
export const EXIT_REPORTED = 0;

/** Exit code of a run that could not read the sources, so its counts would mean nothing. */
export const EXIT_UNREADABLE = 2;

/** The reasons ESLint gives when the pattern leaves nothing to read. */
export const NO_FILE_REASONS: readonly string[] = Object.freeze([
  'file-not-found',
  'all-matched-files-ignored',
]);

export interface ModuleStateFinding {
  /** Path from the root, with `/` separators. */
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly messageId: string;
  readonly message: string;
}

export interface ModuleStateReport {
  /** Sorted by file, then line, then column. */
  readonly findings: readonly ModuleStateFinding[];
}

/** The sources could not be read in full. */
export class ModuleStateReportError extends Error {
  override readonly name = 'ModuleStateReportError';
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function linterFor(root: string): ESLint {
  const plugin: unknown = localPlugin;
  if (!isEslintPlugin(plugin)) throw new ModuleStateReportError('the local plugin has no rules');
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: [...MODULE_STATE_IGNORES] },
      {
        files: [MODULE_STATE_GLOB],
        languageOptions: { parser: tseslint.parser },
        plugins: { local: plugin },
        rules: { [MODULE_STATE_RULE]: 'warn' },
      },
    ],
  });
}

async function lintSources(root: string): Promise<readonly ESLint.LintResult[]> {
  try {
    return await linterFor(root).lintFiles([MODULE_STATE_GLOB]);
  } catch (error) {
    const reason: unknown =
      error instanceof Error ? Reflect.get(error, 'messageTemplate') : undefined;
    if (typeof reason !== 'string' || !NO_FILE_REASONS.includes(reason)) throw error;
    throw new ModuleStateReportError(`no file to read: ${MODULE_STATE_GLOB} below ${root}`);
  }
}

function pathFrom(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function findingOf(file: string, message: Linter.LintMessage): ModuleStateFinding {
  if (message.fatal === true) {
    throw new ModuleStateReportError(
      `could not read ${file}:${String(message.line)}: ${message.message}`,
    );
  }
  return {
    file,
    line: message.line,
    column: message.column,
    messageId: String(message.messageId),
    message: message.message,
  };
}

function byPosition(left: ModuleStateFinding, right: ModuleStateFinding): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  return left.line - right.line || left.column - right.column;
}

/**
 * Runs the rule over the sources below `root`. A message of anything else, such as a disable comment
 * for a rule this run does not load, is no finding.
 */
export async function runModuleStateReport(options: {
  readonly root: string;
}): Promise<ModuleStateReport> {
  const root = path.resolve(options.root);
  const results = await lintSources(root);
  const findings = results.flatMap((result) =>
    result.messages
      .filter((message) => message.fatal === true || message.ruleId === MODULE_STATE_RULE)
      .map((message) => findingOf(pathFrom(root, result.filePath), message)),
  );
  return { findings: findings.toSorted(byPosition) };
}

/** One line per finding, then the count of each package that has findings, then the total. */
export function formatModuleStateReport(report: ModuleStateReport): string {
  const counts = new Map<string, number>();
  for (const { file } of report.findings) {
    const [, name = file] = file.split('/');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [
    ...report.findings.map(
      ({ file, line, column, messageId, message }) =>
        `${file}:${String(line)}:${String(column)} ${messageId} ${message}`,
    ),
    ...[...counts.keys()].toSorted().map((name) => `${name}: ${String(counts.get(name))}`),
    `total: ${String(report.findings.length)}`,
  ].join('\n');
}

function isArgumentError(error: unknown): error is TypeError {
  return (
    error instanceof TypeError && String(Reflect.get(error, 'code')).startsWith('ERR_PARSE_ARGS')
  );
}

export async function main(argv: readonly string[]): Promise<number> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: { root: { type: 'string', default: DEFAULT_ROOT } },
    });
    console.log(formatModuleStateReport(await runModuleStateReport({ root: values.root })));
    return EXIT_REPORTED;
  } catch (error) {
    // an unknown error is not a clean run either: it leaves the process with its own failure
    if (!(error instanceof ModuleStateReportError) && !isArgumentError(error)) throw error;
    console.error(error.message);
    return EXIT_UNREADABLE;
  }
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2));
}
