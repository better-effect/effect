import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { argv } from 'node:process';
import { causeOf, err, ok, op, panic, run } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import ts from 'typescript';
import { ExtractorConfig, ExtractorLogLevel } from '@microsoft/api-extractor';
import type { ExtractorMessage } from '@microsoft/api-extractor';
import { invokeExtractor, readDeclarations } from './airlocks/api-report-io.ts';
import {
  UNDOCUMENTED_MESSAGE_ID,
  docVerdict,
  sourceFileOf,
  undocumentedExports,
} from './api-report-docs.ts';
import type { SourceLayout, UndocumentedMessage } from './api-report-docs.ts';
import { ApiReportUsageError } from './api-report-error.ts';
import { DEFAULT_BASE, changedPaths } from '@better-effect/tools-changed-files/changed-files';
import { publicExportsOf } from './changed-lint-public.ts';
import {
  API_REPORT_FOLDER,
  API_REPORT_TEMP_FOLDER,
  MANIFEST_FILE,
  MODULES_FOLDER,
  SCRIPT_PATH,
  WRITE_FLAG,
  WRITE_TARGET,
  field,
  gitDiff,
  posix,
  projectRootOf,
  readJsonFile,
  reportPathOf,
} from './api-report-settings.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const QUIET_MESSAGES: readonly string[] = ['ae-missing-release-tag'];

export const REPORTED_MESSAGES: readonly string[] = ['ae-forgotten-export'];

export const DEPENDENCY_ONLY_MESSAGES: readonly string[] = ['ae-wrong-input-file-type'];

export const REPORT_LIFECYCLE_MESSAGES: readonly string[] = [
  'console-api-report-not-copied',
  'console-api-report-created',
  'console-api-report-copied',
  'console-api-report-folder-missing',
];

export const API_REPORT_COMPILER_OPTIONS: Readonly<Record<string, unknown>> = {
  target: 'es2023',
  lib: ['es2024', 'esnext.disposable', 'dom'],
  module: 'nodenext',
  moduleResolution: 'nodenext',
  strict: true,
  skipLibCheck: true,
  preserveSymlinks: true,
};

export const EXIT_OK = 0;

export const EXIT_FAILED = 1;

export const EXIT_USAGE = 2;

const USAGE = `usage: node ${SCRIPT_PATH} <project> [${WRITE_FLAG}]`;
const NODE_TYPES = 'node';
const NEWLINE = /\r?\n/;

const AMBIENT_TYPE_ROOT: string = path.dirname(
  path.dirname(createRequire(import.meta.url).resolve('@types/node/package.json')),
);

export type ReportStatus = 'unchanged' | 'written' | 'changed' | 'missing' | 'failed';

export interface ReportResult {
  readonly packageName: string;
  readonly reportPath: string;
  readonly status: ReportStatus;
  readonly diff: readonly string[];
  readonly messages: readonly string[];
}

export interface CheckedMessage {
  readonly messageId: string;
  readonly logLevel: string;
  readonly sourceFilePath?: string | undefined;
}

type Mode = 'check' | 'write';

interface Subject {
  readonly root: string;
  readonly project: string;
  readonly packageName: string;
  readonly entry: string;
  readonly reportPath: string;
}

interface Analysis {
  readonly tempReport: string;
  readonly failures: readonly string[];
}

const usageError = (message: string): Err<ApiReportUsageError> =>
  err(new ApiReportUsageError({ message }));

function typesOf(exportsField: unknown): string | undefined {
  const types = field(field(exportsField, '.'), 'types');
  return typeof types === 'string' ? types : undefined;
}

function hasRootExport(manifest: unknown): boolean {
  const published = field(field(manifest, 'publishConfig'), 'exports');
  return (
    field(field(manifest, 'exports'), '.') !== undefined || field(published, '.') !== undefined
  );
}

async function subjectOf(
  root: string,
  project: string,
): Promise<Result<Subject, ApiReportUsageError>> {
  const manifestPath = posix('packages', project, MANIFEST_FILE);
  const manifestFile = path.join(root, manifestPath);
  if (!existsSync(manifestFile)) {
    return usageError(`unknown project ${project}: ${manifestPath} does not exist`);
  }
  const manifest = await readJsonFile(manifestFile, manifestPath);
  if (manifest.kind !== 'ok') return manifest;
  const packageName = field(manifest.value, 'name');
  const types =
    typesOf(field(field(manifest.value, 'publishConfig'), 'exports')) ??
    typesOf(field(manifest.value, 'exports'));
  if (typeof packageName !== 'string' || types === undefined) {
    return usageError(
      `${manifestPath} needs a name and a "types" entry in publishConfig.exports["."] or exports["."]`,
    );
  }
  const entry = posix('packages', project, types.replace(/^\.\//, ''));
  if (!existsSync(path.join(root, entry))) {
    return usageError(`${entry} does not exist: run the build first`);
  }
  return ok({ root, project, packageName, entry, reportPath: reportPathOf(project, packageName) });
}

export function failsCheck(message: CheckedMessage): boolean {
  if (message.logLevel !== 'error' && message.logLevel !== 'warning') {
    return false;
  }
  if (REPORT_LIFECYCLE_MESSAGES.includes(message.messageId)) {
    return false;
  }
  if (REPORTED_MESSAGES.includes(message.messageId)) {
    return false;
  }
  const inDependency = (message.sourceFilePath ?? '').split(/[\\/]/).includes(MODULES_FOLDER);
  return !(DEPENDENCY_ONLY_MESSAGES.includes(message.messageId) && inDependency);
}

const DEFAULT_TYPES = 'dist/index.d.ts';

function typesEntryOf(folder: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), 'utf8'));
  const published = field(field(field(manifest, 'publishConfig'), 'exports'), '.');
  const types = field(published, 'types');
  return typeof types === 'string' ? types.replace(/^\.\//u, '') : DEFAULT_TYPES;
}

function dependencyPaths(projectRoot: string): Readonly<Record<string, readonly string[]>> {
  const scope = path.join(projectRoot, MODULES_FOLDER, '@better-effect');
  const names = existsSync(scope) ? readdirSync(scope) : [];
  return Object.fromEntries(
    names
      .filter((name) => existsSync(path.join(scope, name, MANIFEST_FILE)))
      .map((name) => [
        `@better-effect/${name}`,
        [path.join(scope, name, typesEntryOf(path.join(scope, name)))],
      ]),
  );
}

function analysisOptions(subject: Subject): Readonly<Record<string, unknown>> {
  const projectRoot = projectRootOf(subject.root, subject.project);
  return {
    ...API_REPORT_COMPILER_OPTIONS,
    types: [NODE_TYPES],
    typeRoots: [AMBIENT_TYPE_ROOT],
    paths: dependencyPaths(projectRoot),
  };
}

function extractorConfig(subject: Subject, tempReport: string): ExtractorConfig {
  const projectRoot = projectRootOf(subject.root, subject.project);
  const entry = path.join(subject.root, subject.entry);
  const reportFileName = path.basename(subject.reportPath);
  return ExtractorConfig.prepare({
    configObject: {
      projectFolder: projectRoot,
      mainEntryPointFilePath: entry,
      compiler: {
        overrideTsconfig: { files: [entry], compilerOptions: analysisOptions(subject) },
      },
      apiReport: {
        enabled: true,
        reportFileName,
        reportFolder: path.join(projectRoot, API_REPORT_FOLDER),
        reportTempFolder: path.dirname(tempReport),
      },
      docModel: { enabled: false },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      newlineKind: 'lf',
      messages: {
        compilerMessageReporting: { default: { logLevel: ExtractorLogLevel.Warning } },
        extractorMessageReporting: {
          default: { logLevel: ExtractorLogLevel.Warning },
          ...Object.fromEntries(
            QUIET_MESSAGES.map((id) => [id, { logLevel: ExtractorLogLevel.None }]),
          ),
          ...Object.fromEntries(
            REPORTED_MESSAGES.map((id) => [
              id,
              { logLevel: ExtractorLogLevel.Warning, addToApiReportFile: true },
            ]),
          ),
        },
        tsdocMessageReporting: { default: { logLevel: ExtractorLogLevel.None } },
      },
    },
    configObjectFullPath: path.join(projectRoot, 'api-extractor.config.json'),
    packageJsonFullPath: path.join(projectRoot, MANIFEST_FILE),
  });
}

function describeMessage(root: string, message: ExtractorMessage): string {
  const file = message.sourceFilePath;
  const where =
    file === undefined
      ? ''
      : `${path.relative(root, file)}:${String(message.sourceFileLine ?? 0)}: `;
  return `${where}${message.messageId} ${message.text}`;
}

function undocumentedOf(message: ExtractorMessage): UndocumentedMessage | undefined {
  const { sourceFilePath: file, sourceFileLine: line, sourceFileColumn: column } = message;
  if (file === undefined || line === undefined || column === undefined) return undefined;
  return { file, line, column, text: message.text };
}

const BUILD_CONFIG = 'rslib.config.ts';
const DIST_ROOT = /root:\s*'(?:\.\/)?([^']+)'/u;
const DEFAULT_DIST = 'dist';
const DEFAULT_SOURCE = 'src';

function layoutOf(subject: Subject): SourceLayout {
  const projectRoot = projectRootOf(subject.root, subject.project);
  const folder = `packages/${subject.project}`;
  const config = path.join(projectRoot, 'tsconfig.lib.json');
  const parsed = ts.readConfigFile(config, (file) => ts.sys.readFile(file));
  const options =
    parsed.config === undefined
      ? undefined
      : ts.parseJsonConfigFileContent(parsed.config, ts.sys, projectRoot).options;
  const sourceDir =
    options?.rootDir === undefined
      ? DEFAULT_SOURCE
      : path.relative(projectRoot, options.rootDir).split(path.sep).join('/');
  const build = path.join(projectRoot, BUILD_CONFIG);
  const distDir = existsSync(build)
    ? (DIST_ROOT.exec(readFileSync(build, 'utf8'))?.[1] ?? DEFAULT_DIST)
    : DEFAULT_DIST;
  return { distDir: `${folder}/${distDir}`, sourceDir: `${folder}/${sourceDir}` };
}

async function docFailures(
  subject: Subject,
  messages: readonly UndocumentedMessage[],
): Promise<readonly string[]> {
  const declarations = await readDeclarations(messages.map((message) => message.file));
  if (declarations.kind === 'failure') return [declarations.error.message];
  if (declarations.kind !== 'ok') return panic(causeOf(declarations));
  const changed = changedPaths(subject.root, DEFAULT_BASE, process.env);
  const layout = layoutOf(subject);
  const verdict = docVerdict(undocumentedExports(messages, declarations.value, subject.root), {
    project: subject.project,
    changed: changed.ok ? changed.files : undefined,
    publicExports: publicExportsOf(subject.root),
    sourceOf: (file) =>
      sourceFileOf(file, layout, (candidate) => existsSync(path.join(subject.root, candidate))),
  });
  for (const note of verdict.notes) console.warn(`note: ${note}`);
  for (const warning of verdict.warnings) console.warn(`warning: ${warning}`);
  return verdict.failures;
}

async function analyse(subject: Subject): Promise<Analysis> {
  const projectRoot = projectRootOf(subject.root, subject.project);
  const tempFolder = path.join(projectRoot, API_REPORT_TEMP_FOLDER);
  const tempReport = path.join(tempFolder, path.basename(subject.reportPath));
  rmSync(tempReport, { force: true });
  const failures: string[] = [];
  const undocumented: UndocumentedMessage[] = [];
  const invoked = await invokeExtractor(
    () => extractorConfig(subject, tempReport),
    (message) => {
      const gap =
        message.messageId === UNDOCUMENTED_MESSAGE_ID ? undocumentedOf(message) : undefined;
      if (gap !== undefined) {
        undocumented.push(gap);
      } else if (failsCheck(message)) {
        failures.push(describeMessage(subject.root, message));
      }
    },
  );
  if (invoked.kind === 'failure') {
    failures.push(`api-extractor stopped on ${subject.entry}: ${invoked.error.message}`);
  } else if (invoked.kind !== 'ok') {
    return panic(causeOf(invoked));
  }
  failures.push(...(await docFailures(subject, undocumented)));
  return { tempReport, failures };
}

function reportResult(
  subject: Subject,
  status: ReportStatus,
  rest: Partial<ReportResult> = {},
): ReportResult {
  return {
    packageName: subject.packageName,
    reportPath: subject.reportPath,
    status,
    diff: [],
    messages: [],
    ...rest,
  };
}

function compare(subject: Subject, mode: Mode, tempReport: string): ReportResult {
  if (!existsSync(tempReport)) {
    return reportResult(subject, 'failed', {
      messages: [`api-extractor wrote no report for ${subject.entry}`],
    });
  }
  const committedFile = path.join(subject.root, subject.reportPath);
  const hasCommitted = existsSync(committedFile);
  const fresh = readFileSync(tempReport, 'utf8');
  const committed = hasCommitted
    ? readFileSync(committedFile, 'utf8').replaceAll('\r\n', '\n')
    : undefined;
  if (committed === fresh) {
    return reportResult(subject, 'unchanged');
  }
  if (mode === 'write') {
    mkdirSync(path.dirname(committedFile), { recursive: true });
    copyFileSync(tempReport, committedFile);
    return reportResult(subject, 'written');
  }
  if (committed === undefined) {
    return reportResult(subject, 'missing');
  }
  const normalised = tempReport.replace(/\.api\.md$/, '.committed.api.md');
  writeFileSync(normalised, committed);
  const diff = gitDiff(normalised, tempReport);
  if (diff.kind === 'failure') {
    return reportResult(subject, 'failed', { messages: [diff.error.message] });
  }
  return diff.kind === 'ok'
    ? reportResult(subject, 'changed', { diff: diff.value })
    : panic(causeOf(diff));
}

async function rootlessCliReport(
  root: string,
  project: string,
  mode: Mode,
): Promise<Result<ReportResult, ApiReportUsageError> | undefined> {
  if (project !== 'cli') return undefined;
  const manifestPath = posix('packages', project, MANIFEST_FILE);
  const manifestFile = path.join(root, manifestPath);
  if (!existsSync(manifestFile)) return undefined;
  const manifest = await readJsonFile(manifestFile, manifestPath);
  if (manifest.kind !== 'ok') return manifest;
  if (hasRootExport(manifest.value)) return undefined;
  const name = field(manifest.value, 'name');
  if (typeof name !== 'string') return undefined;
  const reportPath = reportPathOf(project, name);
  const committedFile = path.join(root, reportPath);
  const subject: Subject = {
    root,
    project,
    packageName: name,
    entry: reportPath,
    reportPath,
  };
  if (mode === 'write') {
    const present = existsSync(committedFile);
    rmSync(committedFile, { force: true });
    return ok(reportResult(subject, present ? 'written' : 'unchanged'));
  }
  if (!existsSync(committedFile)) return ok(reportResult(subject, 'unchanged'));
  return ok(
    reportResult(subject, 'failed', {
      messages: [
        `${reportPath} is stale for ${name}: run pnpm nx run ${project}:${WRITE_TARGET} to remove it`,
      ],
    }),
  );
}

export async function checkApiReport(
  root: string,
  project: string,
  mode: Mode,
): Promise<Result<ReportResult, ApiReportUsageError>> {
  const rootless = await rootlessCliReport(root, project, mode);
  if (rootless !== undefined) return rootless;
  const subject = await subjectOf(root, project);
  if (subject.kind !== 'ok') return subject;
  const { tempReport, failures } = await analyse(subject.value);
  if (failures.length > 0) {
    return ok(reportResult(subject.value, 'failed', { messages: failures }));
  }
  return ok(compare(subject.value, mode, tempReport));
}

function print(result: ReportResult, project: string): number {
  if (result.status === 'unchanged' || result.status === 'written') {
    console.log(`${result.reportPath}: ${result.status}`);
    return EXIT_OK;
  }
  if (result.status === 'missing') {
    console.error(
      `${result.packageName} has no API report at ${result.reportPath}: run pnpm nx run ${project}:${WRITE_TARGET} and commit it`,
    );
  } else if (result.status === 'changed') {
    console.error(
      `${result.reportPath} is out of date for ${result.packageName}: run pnpm nx run ${project}:${WRITE_TARGET} and commit the report`,
    );
    console.error(result.diff.join('\n'));
  } else {
    console.error(result.messages.join('\n'));
  }
  return EXIT_FAILED;
}

const program = (project: string, mode: Mode, cwd: string): Op<number, ApiReportUsageError> =>
  op<{ errors: ApiReportUsageError }>('api-report')(async (ctx) => {
    const checked = await checkApiReport(cwd, project, mode);
    if (checked.kind === 'ok') return print(checked.value, project);
    return checked.kind === 'failure' ? ctx.fail(checked.error) : panic(causeOf(checked));
  });

function firstLine(thrown: unknown): string {
  const text = errorMessage(thrown);
  return text.split(NEWLINE)[0] ?? '';
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const project = args.find((argument) => !argument.startsWith('--'));
  if (project === undefined) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const mode = args.includes(WRITE_FLAG) ? 'write' : 'check';
  const ran = await run(program(project, mode, cwd));
  if (ran.kind === 'ok') return ran.value;
  if (ran.kind === 'failure') {
    console.error(ran.error.message);
    return EXIT_USAGE;
  }
  console.error(firstLine(causeOf(ran)));
  return EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
