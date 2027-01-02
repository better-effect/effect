import type { ScriptEdit } from './tooling-cleanup.ts';
import type { DependencyChange, ToolingChange } from './types.ts';

export const ZOD_RANGE = '^4.6.7';

export const VITEST_RANGE = '^5.0.0';

export const OTEL_API = '@opentelemetry/api';

export const OTEL_API_RANGE = '^1.10.0';

export function isOtelSpecifier(specifier: string): boolean {
  return specifier === OTEL_API || specifier.startsWith(`${OTEL_API}/`);
}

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

export interface ByoKept {
  readonly area: string;
  readonly name: string;
  readonly version: string;
}

export interface DependencyPlan {
  readonly byo?: readonly ByoKept[];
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
