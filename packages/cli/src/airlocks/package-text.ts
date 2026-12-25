import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/core';

export class PackageTextMissing extends NamedError('PackageTextMissing')<{
  readonly packageName: string;
  readonly path: string;
  readonly cause: unknown;
}> {}

export function readPackageText(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained for the planned public signature
  _packageName: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained for the planned public signature
  _path: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained for the planned public signature
  _from: string,
): SyncResult<string, PackageTextMissing> {
  return notImplemented();
}
