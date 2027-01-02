import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { airlockSync, NamedError } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class PackageTextMissing extends NamedError('PackageTextMissing')<{
  readonly message: string;
  readonly packageName: string;
  readonly path: string;
  readonly cause: unknown;
}> {}

export function readPackageText(
  packageName: string,
  path: string,
  from: string,
): SyncResult<string, PackageTextMissing> {
  return airlockSync(
    () => {
      const manifest = createRequire(from).resolve(`${packageName}/package.json`);
      return readFileSync(join(dirname(manifest), path), 'utf8');
    },
    (thrown) =>
      new PackageTextMissing({
        message: `cannot read ${path} of ${packageName}: ${errorMessage(thrown)}`,
        packageName,
        path,
        cause: thrown,
      }),
  );
}
