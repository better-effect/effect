import { argv } from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ApiReportUsageError } from './api-report-error.ts';

export const REPORTED_MESSAGES: readonly string[] = ['ae-forgotten-export'];

export const DEPENDENCY_ONLY_MESSAGES: readonly string[] = ['ae-wrong-input-file-type'];

export const REPORT_LIFECYCLE_MESSAGES: readonly string[] = [
  'console-api-report-not-copied',
  'console-api-report-created',
  'console-api-report-copied',
  'console-api-report-folder-missing',
];

const MODULES_FOLDER = 'node_modules';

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

export async function checkApiReport(
  root: string,
  project: string,
  mode: Mode,
): Promise<Result<ReportResult, ApiReportUsageError>> {
  notImplemented(root, project, mode);
  return await Promise.resolve(
    ok({ packageName: '', reportPath: '', status: 'failed', diff: [], messages: [] }),
  );
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  notImplemented(args, cwd);
  return await Promise.resolve(0);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
