import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type {
  PackageCheckResult,
  PackageFinding,
} from '../../../../packages/tools/package-check/src/index.ts';

const SCRIPT_PATH = path.resolve(
  import.meta.dirname,
  '../../../../packages/tools/package-check/src/index.ts',
);

export interface PackageCheckFailure {
  readonly name: string;
  readonly message: string;
  readonly code: string | undefined;
}

interface PackageCheckModule {
  readonly checkManifest: (manifest: unknown, packageName: string) => readonly PackageFinding[];
  readonly checkPackages: (packagesRoot: string) => Result<PackageCheckResult, PackageCheckFailure>;
  readonly formatFinding: (finding: PackageFinding) => string;
}

function isPackageCheckModule(value: unknown): value is PackageCheckModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'checkManifest') === 'function' &&
    typeof Reflect.get(value, 'checkPackages') === 'function' &&
    typeof Reflect.get(value, 'formatFinding') === 'function'
  );
}

export async function loadPackageCheck(): Promise<PackageCheckModule> {
  const loaded: unknown = await import(pathToFileURL(SCRIPT_PATH).href);
  return isPackageCheckModule(loaded)
    ? loaded
    : unreachable(`${SCRIPT_PATH} does not export checkManifest, checkPackages and formatFinding`);
}
