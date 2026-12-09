import type { ScriptEdit } from './tooling-cleanup.ts';
import type { DependencyChange, ToolingChange } from './types.ts';

export const RELEASE_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  '@better-effect/core': '0.1.0-alpha.0',
  '@better-effect/wire': '0.1.0-alpha.0',
  '@better-effect/cache': '0.1.0-alpha.0',
  '@better-effect/schedule': '0.1.0-alpha.0',
  '@better-effect/test': '0.1.0-alpha.0',
  '@better-effect/kit': '0.1.0-alpha.0',
  '@better-effect/schema': '0.1.0-alpha.0',
});

export const ZOD_RANGE = '^4.6.7';

export function isZodSpecifier(specifier: string): boolean {
  return specifier === 'zod' || specifier.startsWith('zod/');
}

export type DepSource =
  | { readonly kind: 'registry' }
  | {
      readonly kind: 'tarballs';
      readonly dir: string;
      readonly files: readonly string[];
    };

export interface UsedImport {
  readonly specifier: string;
  readonly production: boolean;
}

export interface DependencyPlan {
  readonly packageJsonPath: string;
  readonly changes: readonly DependencyChange[];
  readonly install: boolean;
  readonly kept?: readonly string[];
  readonly tooling?: readonly ToolingChange[];
  readonly scriptEdits?: readonly ScriptEdit[];
  readonly removedTooling?: readonly string[];
  readonly notes?: readonly string[];
}

export interface DependencyOutcome {
  readonly changes: readonly DependencyChange[];
  readonly installCode: number | undefined;
  readonly installOutput: string;
  readonly tooling?: readonly ToolingChange[];
  readonly exitCode: 0 | 7;
}

export const PACKAGE_JSON = 'package.json';

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
