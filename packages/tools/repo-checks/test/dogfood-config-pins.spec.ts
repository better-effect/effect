import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const EXEMPTION_LISTED = Object.freeze([
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/dist-scan.ts',
]);
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const OXLINTRC = '.oxlintrc.json';
const PUBLIC_EXPORTS_OPTION = 'publicExports';
const LINT_CONFIGS: readonly string[] = ['eslint.config.ts', OXLINTRC];
const OVERRIDDEN_FILE = 'packages/test/src/expect.ts';
const REPAIR_EXEMPTION_SOURCES: readonly string[] = Object.freeze([
  'tools/config/lint/scopes.ts',
  OXLINTRC,
]);
const EXEMPTION_SOURCES = Object.freeze(['tools/config/lint/scopes.ts', OXLINTRC]);
const CODEMOD_MODULES = Object.freeze([
  'packages/cli/src/codemod.ts',
  'packages/cli/src/codemod-rules.ts',
]);
const MAX_MODULE_LINES = 400;

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function exemptionTextOf(file: string): string {
  if (file !== OXLINTRC) return textOf(file);
  const config: unknown = JSON.parse(textOf(file), (key, value: unknown) =>
    key === PUBLIC_EXPORTS_OPTION ? undefined : value,
  );
  return JSON.stringify(config);
}

describe('dogfood/config-pins', () => {
  it('[DFL-10] [regression] the dist-scan target of every project runs node with the source condition', () => {
    const nx: unknown = JSON.parse(textOf('nx.json'));
    const defaults: unknown = Reflect.get(
      Object(Reflect.get(Object(nx), 'targetDefaults')),
      'dist-scan',
    );
    const options: unknown = Reflect.get(Object(defaults), 'options');
    const env: unknown = Reflect.get(Object(options), 'env');

    expect(Reflect.get(Object(env), 'NODE_OPTIONS')).toBe(SOURCE_CONDITION);
  });

  for (const file of EXEMPTION_LISTED) {
    it(`[DFL-10] [regression] eslint.config.ts no longer exempts ${file} from no-generic-error`, () => {
      expect(textOf('eslint.config.ts')).not.toContain(`'${file}'`);
    });
  }

  for (const config of LINT_CONFIGS) {
    it(`[DFL-10] [regression] ${config} holds no per-file override for the converted assertion helper`, () => {
      expect(exemptionTextOf(config)).not.toContain(OVERRIDDEN_FILE);
    });
  }

  for (const source of REPAIR_EXEMPTION_SOURCES) {
    it(`[cli-repair-1] [regression] ${source} no longer exempts repair.ts from no-generic-error`, () => {
      expect(exemptionTextOf(source)).not.toContain('packages/cli/src/repair.ts');
    });
  }

  for (const source of REPAIR_EXEMPTION_SOURCES) {
    it(`[rv-move-1] [regression] ${source} no longer exempts the moved release script from no-generic-error`, () => {
      expect(exemptionTextOf(source)).not.toContain('tools/scripts/release-version.ts');
    });
  }

  for (const source of EXEMPTION_SOURCES) {
    it(`[codemod-pin-1] [regression] ${source} no longer exempts codemod.ts from no-generic-error`, () => {
      expect(exemptionTextOf(source)).not.toContain('packages/cli/src/codemod.ts');
    });
  }

  for (const file of CODEMOD_MODULES) {
    it(`[codemod-pin-2] ${file} has at most 400 lines`, () => {
      expect(textOf(file).trimEnd().split('\n').length).toBeLessThanOrEqual(MAX_MODULE_LINES);
    });
  }
});
