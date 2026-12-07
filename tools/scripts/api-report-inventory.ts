import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ApiReportUsageError } from './api-report-error.ts';

export async function reportedPackages(
  root: string,
): Promise<Result<readonly string[], ApiReportUsageError>> {
  notImplemented(root);
  return await Promise.resolve(ok([]));
}

export async function reportProblems(
  root: string,
): Promise<Result<readonly string[], ApiReportUsageError>> {
  notImplemented(root);
  return await Promise.resolve(ok([]));
}
