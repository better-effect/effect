import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ToolIoError } from '@better-effect/tools-io';

export interface PackageFinding {
  readonly packageName: string;
  readonly field: string;
  readonly problem: string;
  readonly fix: string;
}

export interface PackageCheckResult {
  readonly checked: readonly string[];
  readonly findings: readonly PackageFinding[];
}

export const checkManifest: (manifest: unknown, packageName: string) => readonly PackageFinding[] =
  notImplemented;

export const checkPackages: (packagesRoot: string) => SyncResult<PackageCheckResult, ToolIoError> =
  notImplemented;

export const formatFinding: (finding: PackageFinding) => string = notImplemented;
