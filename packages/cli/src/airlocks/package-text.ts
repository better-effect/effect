import { NamedError } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

export class PackageTextMissing extends NamedError('PackageTextMissing')<{
  readonly message: string;
  readonly packageName: string;
  readonly path: string;
  readonly cause: unknown;
}> {}

export const readPackageText: (
  packageName: string,
  path: string,
  from: string,
) => SyncResult<string, PackageTextMissing> = notImplemented;
