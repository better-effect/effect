import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ApiReportUsageError } from './api-report-error.ts';

export const reportedPackages: (
  root: string,
) => Promise<Result<readonly string[], ApiReportUsageError>> = notImplemented;

export const reportProblems: (
  root: string,
) => Promise<Result<readonly string[], ApiReportUsageError>> = notImplemented;
