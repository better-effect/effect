import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/core';

/** A package file could not be read as text. @see https://better-effect.dev/api/cli/PackageTextMissing */
export class PackageTextMissing extends NamedError('PackageTextMissing')<{
  readonly packageName: string;
  readonly path: string;
  readonly cause: unknown;
}> {}

/** Reads a text file shipped with an installed package. @see https://better-effect.dev/api/cli/readPackageText */
export function readPackageText(
  packageName: string,
  path: string,
  from: string,
): SyncResult<string, PackageTextMissing> {
  void packageName;
  void path;
  void from;
  return notImplemented();
}
