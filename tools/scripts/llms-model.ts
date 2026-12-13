export const MANIFEST_FORMAT = 1;
export const MANIFEST_FILE = 'api-manifest.json';
export const LLMS_FILE = 'llms.txt';
export const DEFAULT_OUT_DIR = 'dist/llms';
export const MIGRATION_GUIDE = 'docs/agent-guide/llms-migration.txt';
export const LLMS_TITLE = 'better-effect';
export const LLMS_SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
export const DEFAULT_NAME = /(^|_)DEFAULTS?(_|$)/;
export const WRITE_TRAPS: readonly string[] = ['set', 'defineProperty', 'deleteProperty'];
export const RELEASE_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/;
export const USAGE = 'node tools/scripts/llms.ts [--out <dir>]';
export const EXIT_OK = 0;
export const EXIT_ERROR = 2;

export type ExportKind = 'class' | 'function' | 'constant' | 'interface' | 'type';

export interface ManifestExport {
  readonly name: string;
  readonly kind: ExportKind;
  readonly summary: string;
  readonly value?: string;
  readonly computed?: true;
}

export interface ManifestEntry {
  readonly subpath: string;
  readonly exports: readonly ManifestExport[];
}

export interface ManifestPackage {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entries: readonly ManifestEntry[];
}

export interface ApiManifest {
  readonly format: number;
  readonly release: string;
  readonly packages: readonly ManifestPackage[];
}
