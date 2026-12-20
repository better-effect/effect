import type { LintDiscovery } from '@better-effect/tools-lint-config';
import type { ScopeName } from './scope-names.ts';

type DiscoveredScope = 'package-src' | 'top-level-folders' | 'root-files';

const ROOT_LOCATION_FILES: readonly string[] = Object.freeze([
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  'nx.json',
  'pnpm-workspace.yaml',
]);

export const DISCOVERY: LintDiscovery = Object.freeze({
  workspaceFile: 'pnpm-workspace.yaml',
  packagesFolders: Object.freeze(['packages', 'ze-factory']),
  sourceGlob: 'src/**/*.ts',
  rootLocationFiles: ROOT_LOCATION_FILES,
  layoutReaders: Object.freeze(['packages/tools/repo-checks']),
  names: Object.freeze({
    packageSources: 'package-src',
    topLevelFolders: 'top-level-folders',
    rootFiles: 'root-files',
  }),
});

export const STATIC_SCOPES: Readonly<
  Record<Exclude<ScopeName, DiscoveredScope>, readonly string[]>
> = Object.freeze({
  ts: ['**/*.ts'],
  code: ['packages/**/*.ts', 'tools/**/*.ts', 'ze-factory/**/*.ts'],
  src: ['packages/*/src/**/*.ts'],
  'tool-package-src': [
    'packages/tools/*/src/**/*.ts',
    'packages/ai-sdlc/tools/*/src/**/*.ts',
    'ze-factory/*/*/src/**/*.ts',
  ],
  'ai-sdlc-tool-files': ['packages/ai-sdlc/tools/**/*.ts', 'ze-factory/**/*.ts'],
  'published-package-fixture': ['tools/lint-fixtures/violations/published-package/src/**/*.ts'],
  'console-call-fixture': ['tools/lint-fixtures/violations/console-call.ts'],
  'tooling-packages': [
    'packages/cli/**',
    'packages/lint/**',
    'packages/tools/**',
    'packages/ai-sdlc/tools/**',
    'ze-factory/**',
  ],
  lib: ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'],
  kernel: ['packages/kernel/**'],
  'throw-fixtures': ['tools/fixtures/**', 'tools/lint-fixtures/**', 'packages/*/test/fixtures/**'],
  tools: ['tools/**/*.ts'],
  test: ['**/test/**', '**/*.spec.ts'],
  'spec-files': ['packages/*/test/**', 'tools/**/test/**', '**/*.spec.ts'],
  'strict-equal-specs': ['packages/core/test/**'],
  'config-files': ['**/*.config.ts', '**/*.plugin.ts'],
  'tool-scripts': ['tools/scripts/**/*.ts'],
  'strict-boolean-scope': [
    'packages/**/*.ts',
    'ze-factory/**/*.ts',
    'tools/config/**/*.ts',
    'tools/scripts/**/*.ts',
    'tools/lint-local/**/*.ts',
    'tools/lint-fixtures/test/**/*.ts',
    'tools/lint-fixtures/clean/**/*.ts',
    'tools/lint-fixtures/violations/**/*.ts',
    'tools/rstest.config.ts',
  ],
  'kernel-folder': ['packages/kernel'],
  'tools-border': ['tools/scripts/airlocks'],
  'named-error-modules': ['@better-effect/kernel', 'packages/kernel/src/named-error'],
  'airlock-modules': [
    'packages/core/src/airlock',
    'packages/kernel/src/airlock',
    'packages/kernel/src/airlock-sync',
    'packages/core/src/index',
  ],
  'unwrap-modules': ['packages/core/src/result', 'packages/core/src/index'],
});
