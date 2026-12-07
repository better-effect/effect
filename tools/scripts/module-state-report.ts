import path from 'node:path';
import { err, NamedError, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import localPlugin from '../lint-local/plugin.ts';
import { lintFiles, readFlags } from './airlocks/module-state-io.ts';
import type { ScriptIoError } from './script-io-error.ts';

export const MODULE_STATE_GLOB = 'packages/*/src/**/*.ts';

export const MODULE_STATE_IGNORES: readonly string[] = Object.freeze([
  '**/*.spec.ts',
  '**/*.d.ts',
  'packages/*/src/**/test/**',
]);

export const MODULE_STATE_RULE = 'local/no-module-state';

export const DEFAULT_ROOT = '.';

export const EXIT_REPORTED = 0;

export const EXIT_UNREADABLE = 2;

export const EXIT_DEFECT = 1;

export interface ModuleStateFinding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly messageId: string;
  readonly message: string;
}

export interface ModuleStateReport {
  readonly findings: readonly ModuleStateFinding[];
}

export class ModuleStateReportError extends NamedError('ModuleStateReportError')<{
  readonly message: string;
}> {}

type ReportFailure = ModuleStateReportError | ScriptIoError;

const reportError = (message: string): Err<ModuleStateReportError> =>
  err(new ModuleStateReportError({ message }));

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function configFor(): Result<readonly Linter.Config[], ModuleStateReportError> {
  const plugin: unknown = localPlugin;
  if (!isEslintPlugin(plugin)) return reportError('the local plugin has no rules');
  return ok([
    { ignores: [...MODULE_STATE_IGNORES] },
    {
      files: [MODULE_STATE_GLOB],
      languageOptions: { parser: tseslint.parser },
      plugins: { local: plugin },
      rules: { [MODULE_STATE_RULE]: 'warn' },
    },
  ]);
}

function pathFrom(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function findingOf(
  file: string,
  message: Linter.LintMessage,
): Result<ModuleStateFinding, ModuleStateReportError> {
  if (message.fatal === true) {
    return reportError(`could not read ${file}:${String(message.line)}: ${message.message}`);
  }
  return ok({
    file,
    line: message.line,
    column: message.column,
    messageId: String(message.messageId),
    message: message.message,
  });
}

function byPosition(left: ModuleStateFinding, right: ModuleStateFinding): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  return left.line - right.line || left.column - right.column;
}

function findingsOf(
  root: string,
  results: readonly ESLint.LintResult[],
): Result<readonly ModuleStateFinding[], ModuleStateReportError> {
  const findings: ModuleStateFinding[] = [];
  for (const result of results) {
    const file = pathFrom(root, result.filePath);
    for (const message of result.messages) {
      if (message.fatal !== true && message.ruleId !== MODULE_STATE_RULE) continue;
      const finding = findingOf(file, message);
      if (finding.kind !== 'ok') return finding;
      findings.push(finding.value);
    }
  }
  return ok(findings);
}

export async function runModuleStateReport(options: {
  readonly root: string;
}): Promise<Result<ModuleStateReport, ReportFailure>> {
  const root = path.resolve(options.root);
  const config = configFor();
  if (config.kind !== 'ok') return config;
  const results = await lintFiles(root, config.value, MODULE_STATE_GLOB);
  if (results.kind !== 'ok') return results;
  const findings = findingsOf(root, results.value);
  if (findings.kind !== 'ok') return findings;
  return ok({ findings: findings.value.toSorted(byPosition) });
}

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

async function execute(argv: readonly string[]): Promise<Result<number, ReportFailure>> {
  const flags = await readFlags(argv, DEFAULT_ROOT);
  if (flags.kind !== 'ok') return flags;
  const report = await runModuleStateReport({ root: flags.value.root });
  if (report.kind !== 'ok') return report;
  console.log(formatModuleStateReport(report.value));
  return ok(EXIT_REPORTED);
}

const program = (argv: readonly string[]): Op<number, ReportFailure> =>
  op<{ errors: ReportFailure }>('module-state-report')(async (ctx) => {
    const result = await execute(argv);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Result<number, ReportFailure>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  const outcome = await run(program(argv));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return outcome.kind === 'failure' ? EXIT_UNREADABLE : EXIT_DEFECT;
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2));
}
