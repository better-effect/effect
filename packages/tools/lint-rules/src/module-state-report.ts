import path from 'node:path';
import { causeOf, NamedError, op, panic, run, err, ok } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { outcomeMessage } from '@better-effect/kernel/guards';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import {
  lintFiles,
  loadPlugin,
  loadPublicExports,
  readFlags,
  writeFixes,
} from './airlocks/module-state-io.ts';
import type { PublicExportNames } from './airlocks/module-state-io.ts';
import { runEntry } from './entry.ts';

export const ALWAYS_IGNORED: readonly string[] = Object.freeze(['**/*.spec.ts', '**/*.d.ts']);

export const MODULE_STATE_RULE = 'local/no-module-state';

export const DEFAULT_ROOT = '.';

export const EXIT_REPORTED = 0;

export const EXIT_UNREADABLE = 2;

export const EXIT_DEFECT = 1;

export interface ModuleStateSettings {
  readonly plugin: string;
  readonly glob: string;
  readonly ignores: readonly string[];
  readonly publicExports: string;
}

export interface ModuleStateReportOptions extends ModuleStateSettings {
  readonly root: string;
  readonly fix?: boolean;
  readonly files?: readonly string[];
}

export interface ModuleStateFinding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly messageId: string;
  readonly message: string;
}

export interface ModuleStateReport {
  readonly findings: readonly ModuleStateFinding[];
  readonly fixed: readonly string[];
}

export class ModuleStateReportError extends NamedError('ModuleStateReportError')<{
  readonly message: string;
}> {}

type ReportFailure = ModuleStateReportError | ScriptIoError;

interface NamedFile {
  readonly file: string;
  readonly target: string;
}

interface LintPlan {
  readonly root: string;
  readonly config: readonly Linter.Config[];
  readonly glob: string;
  readonly fix: boolean;
  readonly files: readonly NamedFile[];
}

const reportError = (message: string): Err<ModuleStateReportError> =>
  err(new ModuleStateReportError({ message }));

function valueOf<A>(fail: (error: ReportFailure) => never, result: Result<A, ReportFailure>): A {
  if (result.kind === 'ok') return result.value;
  if (result.kind === 'failure') return fail(result.error);
  return panic(causeOf(result));
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function isGlob(value: unknown): boolean {
  return typeof value === 'string' && value !== '';
}

function configOf(
  plugin: ESLint.Plugin,
  glob: string,
  ignores: readonly string[],
  publicExports: PublicExportNames,
): readonly Linter.Config[] {
  return [
    { ignores: [...ALWAYS_IGNORED, ...ignores] },
    {
      files: [glob],
      languageOptions: { parser: tseslint.parser },
      plugins: { local: plugin },
      rules: { [MODULE_STATE_RULE]: ['warn', { publicExports }] },
    },
  ];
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
  const lines = left.line - right.line;
  return lines === 0 ? left.column - right.column : lines;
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

const targetsOf = (plan: LintPlan): Op<readonly string[], ReportFailure> =>
  op<{ errors: ReportFailure }>('module-state-targets')(async (ctx) => {
    if (plan.files.length === 0) return [];
    const known = valueOf(ctx.fail, await lintFiles(plan.root, plan.config, plan.glob));
    const readable = new Set(known.map((result) => result.filePath));
    const refused = plan.files.find(({ target }) => !readable.has(target));
    if (refused !== undefined) {
      return ctx.fail(
        new ModuleStateReportError({ message: `${refused.file} is not a file the report reads` }),
      );
    }
    return [...new Set(plan.files.map(({ target }) => target))];
  });

const fixesModuleState = (message: Linter.LintMessage): boolean =>
  message.ruleId === MODULE_STATE_RULE;

const lintTargets = (plan: LintPlan): Op<readonly ESLint.LintResult[], ReportFailure> =>
  op<{ errors: ReportFailure }>('module-state-lint')(async (ctx) => {
    const targets = await ctx.use(targetsOf(plan));
    const patterns = targets.length === 0 ? plan.glob : targets;
    const fix = plan.fix ? fixesModuleState : undefined;
    return valueOf(ctx.fail, await lintFiles(plan.root, plan.config, patterns, fix));
  });

export function moduleStateReport(
  options: ModuleStateReportOptions,
): Op<ModuleStateReport, ReportFailure> {
  const { plugin, glob, publicExports, fix = false, files: named = [] } = options;
  const ignores = [...options.ignores];
  const root = path.resolve(options.root);
  const listed: unknown = named;
  if (!Array.isArray(listed)) return panic(new TypeError('files must be an array'));
  const files = named.map((file) => ({ file, target: path.resolve(root, file) }));
  return op<{ errors: ReportFailure }>('module-state-report')(async (ctx) => {
    if (files.length > 0 && !fix) {
      return ctx.fail(new ModuleStateReportError({ message: 'files are taken only with --fix' }));
    }
    if (!isGlob(glob)) {
      return ctx.fail(new ModuleStateReportError({ message: 'glob must be a non-empty string' }));
    }
    const loaded = valueOf(ctx.fail, await loadPlugin(plugin));
    if (!isEslintPlugin(loaded)) {
      return ctx.fail(
        new ModuleStateReportError({ message: `${plugin} exports no plugin with rules` }),
      );
    }
    const names = valueOf(ctx.fail, await loadPublicExports(publicExports, root));
    const config = configOf(loaded, glob, ignores, names);
    const results = await ctx.use(lintTargets({ root, config, glob, fix, files }));
    const findings = valueOf(ctx.fail, findingsOf(root, results));
    const changed = results.filter((result) => result.output !== undefined);
    valueOf(ctx.fail, await writeFixes(changed));
    return {
      findings: findings.toSorted(byPosition),
      fixed: changed.map((result) => pathFrom(root, result.filePath)).toSorted(),
    };
  });
}

export async function runModuleStateReport(
  options: ModuleStateReportOptions,
): Promise<Result<ModuleStateReport, ReportFailure>> {
  return run(moduleStateReport(options));
}

export function formatModuleStateReport(report: ModuleStateReport, glob: string): string {
  const at = glob.split('/').findIndex((segment) => segment.includes('*'));
  const counts = new Map<string, number>();
  for (const { file } of report.findings) {
    const name = file.split('/')[at] ?? file;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [
    ...report.fixed.map((file) => `fixed: ${file}`),
    ...report.findings.map(
      ({ file, line, column, messageId, message }) =>
        `${file}:${String(line)}:${String(column)} ${messageId} ${message}`,
    ),
    ...[...counts.keys()].toSorted().map((name) => `${name}: ${String(counts.get(name))}`),
    `total: ${String(report.findings.length)}`,
  ].join('\n');
}

const program = (argv: readonly string[]): Op<string, ReportFailure> =>
  op<{ errors: ReportFailure }>('module-state-command')(async (ctx) => {
    const flags = valueOf(ctx.fail, await readFlags(argv, DEFAULT_ROOT));
    const { plugin = '', glob = '', publicExports = '' } = flags;
    if (plugin === '') {
      return ctx.fail(new ModuleStateReportError({ message: '--plugin is required' }));
    }
    if (glob === '') {
      return ctx.fail(new ModuleStateReportError({ message: '--glob is required' }));
    }
    if (publicExports === '') {
      return ctx.fail(new ModuleStateReportError({ message: '--public-exports is required' }));
    }
    const report = await ctx.use(moduleStateReport({ ...flags, plugin, glob, publicExports }));
    return formatModuleStateReport(report, glob);
  });

export async function main(argv: readonly string[]): Promise<number> {
  const outcome = await run(program(argv));
  if (outcome.kind === 'ok') {
    console.log(outcome.value);
    return EXIT_REPORTED;
  }
  console.error(outcomeMessage(outcome));
  return outcome.kind === 'failure' ? EXIT_UNREADABLE : EXIT_DEFECT;
}

if (process.argv[1] === import.meta.filename) {
  runEntry(async () => main(process.argv.slice(2)));
}
