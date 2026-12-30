import type { CatalogueRow } from '../../src/catalogue/row-types.ts';
import type { RepoSettings } from '../../src/repo/repo-configs.ts';
import type { InternalSetting } from '../../src/repo/rule-blocks.ts';
import type { RepoLayout, Scope, Scopes } from '../../src/repo/scopes.ts';

export const FIXTURE_SCOPES = Object.freeze({
  ts: ['**/*.ts'],
  code: ['packages/**/*.ts', 'tools/**/*.ts'],
  src: ['packages/*/src/**/*.ts'],
  'tool-package-src': ['packages/tools/*/src/**/*.ts'],
  lib: ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'],
  kernel: ['packages/kernel/**'],
  tools: ['tools/**/*.ts'],
  test: ['**/test/**', '**/*.spec.ts'],
  'unreachable-spec': ['packages/core/test/unreachable.spec.ts'],
  'kernel-folder': ['packages/kernel'],
} as const satisfies Scopes);

const FIXTURE_ORDER: readonly Scope[] = Object.freeze([
  ['ts'],
  ['code'],
  ['src'],
  ['src', 'tool-package-src'],
  ['lib'],
  ['kernel'],
  ['tools'],
  ['test'],
]);

export const FIXTURE_LAYOUT: RepoLayout = Object.freeze({
  scopes: FIXTURE_SCOPES,
  order: FIXTURE_ORDER,
});

export const FIXTURE_REPO: RepoSettings = Object.freeze({
  ...FIXTURE_LAYOUT,
  settingsOf: (row: CatalogueRow): readonly InternalSetting[] =>
    row.status === 'built' ? [{ gate: 'root', level: row.severity }] : [],
  borrowed: [],
});
