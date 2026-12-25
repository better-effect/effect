import { notImplemented } from '@better-effect/kernel';

export interface CompilerSetup {
  readonly label: string;
  readonly libraries: readonly string[];
  readonly globalTypes: string;
}

export const NODE_SETUP: CompilerSetup = Object.freeze({
  label: 'node',
  libraries: Object.freeze(['lib.es2024.d.ts', 'lib.esnext.disposable.d.ts', 'lib.dom.d.ts']),
  globalTypes: 'node',
});

export const WORKERS_SETUP: CompilerSetup = Object.freeze({
  label: 'workers',
  libraries: Object.freeze(['lib.es2024.d.ts', 'lib.esnext.disposable.d.ts']),
  globalTypes: '@cloudflare/workers-types',
});

export const setupOf: (fileName: string) => CompilerSetup = notImplemented;
