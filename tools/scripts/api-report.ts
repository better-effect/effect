import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { argv } from 'node:process';
import { Extractor, ExtractorConfig, ExtractorLogLevel } from '@microsoft/api-extractor';
import type { ExtractorMessage } from '@microsoft/api-extractor';

/** Folder of a package that holds its committed report. */
export const API_REPORT_FOLDER = 'etc';

/** Folder of a package, ignored by git, where API Extractor writes the fresh report. */
export const API_REPORT_TEMP_FOLDER = 'out-tsc/api-report';

export const API_REPORT_SUFFIX = '.api.md';

/** Message ids that are neither shown nor written into a report. */
export const QUIET_MESSAGES: readonly string[] = ['ae-missing-release-tag', 'ae-undocumented'];

/** Message ids that are written into the report as warning lines. */
export const REPORTED_MESSAGES: readonly string[] = ['ae-forgotten-export'];

/** Message ids that do not fail the check for a file under `node_modules`. */
export const DEPENDENCY_ONLY_MESSAGES: readonly string[] = ['ae-wrong-input-file-type'];

/** API Extractor's bookkeeping about its own report comparison; never a failure. */
export const REPORT_LIFECYCLE_MESSAGES: readonly string[] = [
  'console-api-report-not-copied',
  'console-api-report-created',
  'console-api-report-copied',
  'console-api-report-folder-missing',
];

export const CHECK_TARGET = 'api-report';
export const WRITE_TARGET = 'api-report-write';
export const SCRIPT_PATH = 'tools/scripts/api-report.ts';
export const WRITE_FLAG = '--write';

/** The compiler options of the analysis; the same language level and libraries as `tsconfig.base.json`. */
export const API_REPORT_COMPILER_OPTIONS: Readonly<Record<string, unknown>> = {
  target: 'es2023',
  lib: ['es2024', 'esnext.disposable', 'dom'],
  module: 'nodenext',
  moduleResolution: 'nodenext',
  strict: true,
  skipLibCheck: true,
  preserveSymlinks: true,
};

const USAGE = `usage: node ${SCRIPT_PATH} <project> [${WRITE_FLAG}]`;
const NODE_TYPES = 'node';
const MODULES_FOLDER = 'node_modules';
const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;
const GIT_DIFFERS = 1;
const REQUIRED_DEPENDS_ON: readonly string[] = ['build', '^build'];
const NX_FILE = 'nx.json';
const PROJECT_FILE = 'project.json';
const MANIFEST_FILE = 'package.json';
const GIT_DIFF_ARGUMENTS: readonly string[] = [
  '-c',
  'core.autocrlf=false',
  'diff',
  '--no-index',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--text',
  '--',
];
const NEWLINE = /\r?\n/;

/** Where the ambient `@types/node` is found, from any working directory. */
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

/** Raised when a root cannot be checked at all; the command exits 2. */
export class ApiReportUsageError extends Error {}

/** The parts of an API Extractor message that decide whether it fails the check. */
export interface CheckedMessage {
  readonly messageId: string;
  readonly logLevel: string;
  readonly sourceFilePath?: string | undefined;
}

type Mode = 'check' | 'write';
type JsonRecord = Readonly<Record<string, unknown>>;

interface Subject {
  readonly root: string;
  readonly project: string;
  readonly packageName: string;
  readonly entry: string;
  readonly reportPath: string;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function posix(...segments: readonly string[]): string {
  return segments.join('/');
}

function readJson(file: string, display: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ApiReportUsageError(`${display} is not valid JSON`);
  }
}

function typesOf(exportsField: unknown): string | undefined {
  const types = field(field(exportsField, '.'), 'types');
  return typeof types === 'string' ? types : undefined;
}

function unscopedName(packageName: string): string {
  return packageName.replace(/^@[^/]+\//, '');
}

function subjectOf(root: string, project: string): Subject {
  const manifestPath = posix('packages', project, MANIFEST_FILE);
  const manifestFile = path.join(root, manifestPath);
  if (!existsSync(manifestFile)) {
    throw new ApiReportUsageError(`unknown project ${project}: ${manifestPath} does not exist`);
  }
  const manifest = readJson(manifestFile, manifestPath);
  const packageName = field(manifest, 'name');
  const types =
    typesOf(field(field(manifest, 'publishConfig'), 'exports')) ??
    typesOf(field(manifest, 'exports'));
  if (typeof packageName !== 'string' || types === undefined) {
    throw new ApiReportUsageError(
      `${manifestPath} needs a name and a "types" entry in publishConfig.exports["."] or exports["."]`,
    );
  }
  const entry = posix('packages', project, types.replace(/^\.\//, ''));
  if (!existsSync(path.join(root, entry))) {
    throw new ApiReportUsageError(`${entry} does not exist: run the build first`);
  }
  const reportPath = posix(
    'packages',
    project,
    API_REPORT_FOLDER,
    `${unscopedName(packageName)}${API_REPORT_SUFFIX}`,
  );
  return { root, project, packageName, entry, reportPath };
}

/** Whether a failure of `message` stops the check. */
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

function analysisOptions(subject: Subject): Readonly<Record<string, unknown>> {
  const projectRoot = path.join(subject.root, 'packages', subject.project);
  return {
    ...API_REPORT_COMPILER_OPTIONS,
    types: [NODE_TYPES],
    typeRoots: [AMBIENT_TYPE_ROOT],
    paths: {
      '@better-effect/*': [
        posix(projectRoot, MODULES_FOLDER, '@better-effect', '*', 'dist', 'index.d.ts'),
      ],
    },
  };
}

function extractorConfig(subject: Subject, tempReport: string): ExtractorConfig {
  const projectRoot = path.join(subject.root, 'packages', subject.project);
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

interface Analysis {
  readonly tempReport: string;
  readonly failures: readonly string[];
}

function analyse(subject: Subject): Analysis {
  const projectRoot = path.join(subject.root, 'packages', subject.project);
  const tempFolder = path.join(projectRoot, API_REPORT_TEMP_FOLDER);
  const tempReport = path.join(tempFolder, path.basename(subject.reportPath));
  rmSync(tempReport, { force: true });
  const failures: string[] = [];
  try {
    Extractor.invoke(extractorConfig(subject, tempReport), {
      localBuild: false,
      messageCallback: (message) => {
        message.handled = true;
        if (failsCheck(message)) {
          failures.push(describeMessage(subject.root, message));
        }
      },
    });
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split(NEWLINE)[0];
    failures.push(`api-extractor stopped on ${subject.entry}: ${first ?? ''}`);
  }
  return { tempReport, failures };
}

function gitDiff(
  committed: string,
  fresh: string,
): { readonly lines: readonly string[]; readonly error?: string } {
  const result = spawnSync('git', [...GIT_DIFF_ARGUMENTS, committed, fresh], { encoding: 'utf8' });
  if (result.status !== GIT_DIFFERS) {
    const detail = result.error?.message ?? result.stderr.trim();
    return { lines: [], error: `git diff failed: ${detail}` };
  }
  return { lines: result.stdout.split('\n').filter((line) => line !== '') };
}

function outcome(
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
    return outcome(subject, 'failed', {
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
    return outcome(subject, 'unchanged');
  }
  if (mode === 'write') {
    mkdirSync(path.dirname(committedFile), { recursive: true });
    copyFileSync(tempReport, committedFile);
    return outcome(subject, 'written');
  }
  if (committed === undefined) {
    return outcome(subject, 'missing');
  }
  const normalised = tempReport.replace(/\.api\.md$/, '.committed.api.md');
  writeFileSync(normalised, committed);
  const diff = gitDiff(normalised, tempReport);
  if (diff.error !== undefined) {
    return outcome(subject, 'failed', { messages: [diff.error] });
  }
  return outcome(subject, 'changed', { diff: diff.lines });
}

/** Writes the fresh report of one package to its temporary folder and compares it with the committed one. */
export function checkApiReport(root: string, project: string, mode: Mode): ReportResult {
  const subject = subjectOf(root, project);
  const analysis = analyse(subject);
  if (analysis.failures.length > 0) {
    return outcome(subject, 'failed', { messages: analysis.failures });
  }
  return compare(subject, mode, analysis.tempReport);
}

function publishedFolders(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) {
    return [];
  }
  return readdirSync(packages)
    .filter((folder) => existsSync(path.join(packages, folder, MANIFEST_FILE)))
    .filter(
      (folder) =>
        field(
          readJson(
            path.join(packages, folder, MANIFEST_FILE),
            posix('packages', folder, MANIFEST_FILE),
          ),
          'private',
        ) !== true,
    )
    .sort();
}

/** The folders under `packages/` that hold a published package. */
export function reportedPackages(root: string): readonly string[] {
  return publishedFolders(root);
}

function trackedFiles(root: string): ReadonlySet<string> {
  const result = spawnSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (result.status !== 0) {
    throw new ApiReportUsageError(`git ls-files failed in ${root}: ${result.stderr.trim()}`);
  }
  return new Set(result.stdout.split('\0'));
}

function targetDefaults(root: string): JsonRecord {
  const file = path.join(root, NX_FILE);
  if (!existsSync(file)) {
    return {};
  }
  const defaults = field(readJson(file, NX_FILE), 'targetDefaults');
  return isRecord(defaults) ? defaults : {};
}

function projectTargets(root: string, folder: string): JsonRecord | undefined {
  const relative = posix('packages', folder, PROJECT_FILE);
  const file = path.join(root, relative);
  if (!existsSync(file)) {
    return undefined;
  }
  const targets = field(readJson(file, relative), 'targets');
  return isRecord(targets) ? targets : {};
}

function effective(target: JsonRecord | undefined, defaults: JsonRecord, key: string): unknown {
  return field(target, key) ?? field(defaults, key);
}

function targetProblems(
  folder: string,
  name: string,
  target: unknown,
  defaults: JsonRecord,
): readonly string[] {
  const where = `packages/${folder}/${PROJECT_FILE}`;
  const expected = `node ${SCRIPT_PATH} ${folder}${name === WRITE_TARGET ? ` ${WRITE_FLAG}` : ''}`;
  const record = isRecord(target) ? target : undefined;
  if (record === undefined) {
    return [`${where} has no "${name}" target: add it with the command "${expected}"`];
  }
  const problems: string[] = [];
  if (field(field(record, 'options'), 'command') !== expected) {
    problems.push(`target "${name}" of ${where} must run "${expected}"`);
  }
  const dependsOn = effective(record, defaults, 'dependsOn');
  const depends = Array.isArray(dependsOn) ? dependsOn : [];
  if (!REQUIRED_DEPENDS_ON.every((dependency) => depends.includes(dependency))) {
    problems.push(
      `target "${name}" must depend on ${REQUIRED_DEPENDS_ON.join(' and ')}: set dependsOn in ${where} or in the "${name}" default of ${NX_FILE}`,
    );
  }
  if (name === WRITE_TARGET && effective(record, defaults, 'cache') !== false) {
    problems.push(
      `target "${name}" must set "cache": false, in ${where} or in the "${name}" default of ${NX_FILE}`,
    );
  }
  return problems;
}

function folderProblems(
  root: string,
  folder: string,
  tracked: ReadonlySet<string>,
  defaults: JsonRecord,
): readonly string[] {
  const manifestPath = posix('packages', folder, MANIFEST_FILE);
  const name = field(readJson(path.join(root, manifestPath), manifestPath), 'name');
  const packageName = typeof name === 'string' ? name : folder;
  const report = posix(
    'packages',
    folder,
    API_REPORT_FOLDER,
    `${unscopedName(packageName)}${API_REPORT_SUFFIX}`,
  );
  const targets = projectTargets(root, folder);
  const problems = [CHECK_TARGET, WRITE_TARGET].flatMap((target) =>
    targetProblems(
      folder,
      target,
      field(targets, target),
      isRecord(defaults[target]) ? defaults[target] : {},
    ),
  );
  if (!tracked.has(report)) {
    problems.push(
      `${report} is not in git: run pnpm nx run ${folder}:${WRITE_TARGET} and add the report`,
    );
  }
  return problems.map((problem) => `${packageName}: ${problem}`);
}

/** What keeps a published package out of the report gate; empty when every package takes part. */
export function reportProblems(root: string): readonly string[] {
  const tracked = trackedFiles(root);
  const defaults = targetDefaults(root);
  return publishedFolders(root).flatMap((folder) =>
    folderProblems(root, folder, tracked, defaults),
  );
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

/** Runs the command for the arguments after the script name; returns the exit code. */
export function main(args: readonly string[]): number {
  const project = args.find((argument) => !argument.startsWith('--'));
  if (project === undefined) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  try {
    const mode = args.includes(WRITE_FLAG) ? 'write' : 'check';
    return print(checkApiReport(process.cwd(), project, mode), project);
  } catch (error) {
    if (error instanceof ApiReportUsageError) {
      console.error(error.message);
      return EXIT_USAGE;
    }
    throw error;
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2));
}
