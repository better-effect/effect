import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/core';

export class PackageTextMissing extends NamedError('PackageTextMissing')<{
  readonly packageName: string;
  readonly path: string;
  readonly cause: unknown;
}> {}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- these parameters belong to the public RED stub signature
export function readPackageText(
  _packageName: string,
  _path: string,
  _from: string,
): SyncResult<string, PackageTextMissing> {
  return notImplemented();
}
