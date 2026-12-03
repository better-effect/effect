// The committed API report of each published package (Q93.1, DL-173).
// Usage: node tools/scripts/api-report.ts <project> [--write]
import { argv } from 'node:process';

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
  readonly sourceFilePath?: string;
}

/** RED stub, replaced by GREEN of #377. */
export const checkApiReport: (
  root: string,
  project: string,
  mode: 'check' | 'write',
) => ReportResult = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const reportedPackages: (root: string) => readonly string[] = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const reportProblems: (root: string) => readonly string[] = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const failsCheck: (message: CheckedMessage) => boolean = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const main: (args: readonly string[]) => number = () => {
  throw new Error('not implemented');
};

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2));
}
