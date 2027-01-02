import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { causeOf, err, ok, op, panic, run } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { ExtractorConfig, ExtractorLogLevel } from '@microsoft/api-extractor';
import type { ExtractorMessage } from '@microsoft/api-extractor';
import { ambientTypeRoot } from '@better-effect/tools-io/typescript-source';
import { invokeExtractor } from './airlocks/api-report-io.ts';
import { UNDOCUMENTED_MESSAGE_ID, docFailures } from './api-report-docs.ts';
import type { UndocumentedMessage } from './api-report-docs.ts';
import { ApiReportUsageError } from './api-report-error.ts';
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
  kitReportText,
  projectRootOf,
  reportPart,
  rootlessCliReport,
  subjectsOf,
} from './api-report-settings.ts';
import type { Subject } from './api-report-settings.ts';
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

interface Analysis {
  readonly tempReport: string;
  readonly failures: readonly string[];
}

const usageError = (message: string): Err<ApiReportUsageError> =>
  err(new ApiReportUsageError({ message }));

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
    typeRoots: [ambientTypeRoot(import.meta.url)],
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

async function analyse(subject: Subject, tempFolder: string): Promise<Analysis> {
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

function compare(subject: Subject, mode: Mode, tempReport: string, copy: boolean): ReportResult {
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
    if (copy) copyFileSync(tempReport, committedFile);
    else renameSync(tempReport, committedFile);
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

async function readEntry(
  subject: Subject,
  tempFolder: string,
): Promise<Result<{ readonly header: string; readonly line: string }, ReportResult>> {
  const { tempReport, failures } = await analyse(subject, tempFolder);
  if (failures.length > 0) return err(reportResult(subject, 'failed', { messages: failures }));
  const text = existsSync(tempReport) ? readFileSync(tempReport, 'utf8') : '';
  const parsed = reportPart(text);
  if (parsed === undefined) {
    const detail = text === '' ? 'wrote no report' : 'wrote a malformed report';
    const message = `api-extractor ${detail} for ${subject.entry}`;
    return err(reportResult(subject, 'failed', { messages: [message] }));
  }
  return ok({
    header: parsed.header,
    line: `// ${subject.packageName}${(subject.subpath ?? '').slice(1)}\n${parsed.block}`,
  });
}

async function combinedReport(
  subjects: readonly Subject[],
  mode: Mode,
): Promise<Result<ReportResult, ApiReportUsageError>> {
  const first = subjects[0];
  if (first === undefined) return usageError('the report selection was empty');
  const parent = path.join(projectRootOf(first.root, first.project), API_REPORT_TEMP_FOLDER);
  mkdirSync(parent, { recursive: true });
  const tempFolder = mkdtempSync(path.join(parent, 'kit-'));
  const lines: string[] = [];
  let header = '';
  try {
    for (const subject of subjects) {
      const section = await readEntry(subject, tempFolder);
      if (section.kind === 'failure') return ok(section.error);
      if (section.kind !== 'ok') return panic(causeOf(section));
      if (header === '') header = section.value.header;
      lines.push(section.value.line);
    }
    const tempReport = path.join(tempFolder, path.basename(first.reportPath));
    writeFileSync(tempReport, kitReportText(header, lines));
    return ok(compare(first, mode, tempReport, false));
  } finally {
    rmSync(tempFolder, { recursive: true, force: true });
  }
}

export async function checkApiReport(
  root: string,
  project: string,
  mode: Mode,
): Promise<Result<ReportResult, ApiReportUsageError>> {
  const rootless = await rootlessCliReport(root, project, mode);
  if (rootless !== undefined) return rootless;
  const selected = await subjectsOf(root, project);
  if (selected.kind !== 'ok') return selected;
  const first = selected.value[0];
  if (first === undefined) return usageError(`no report subject for ${project}`);
  if (first.subpath !== undefined) return combinedReport(selected.value, mode);
  const tempFolder = path.join(projectRootOf(first.root, first.project), API_REPORT_TEMP_FOLDER);
  const analysed = await analyse(first, tempFolder);
  if (analysed.failures.length > 0) {
    return ok(reportResult(first, 'failed', { messages: analysed.failures }));
  }
  return ok(compare(first, mode, analysed.tempReport, true));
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
