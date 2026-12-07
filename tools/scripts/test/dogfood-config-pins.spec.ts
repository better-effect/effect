import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const EXEMPTION_LISTED = Object.freeze([
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/dist-scan.ts',
]);
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const LINT_CONFIGS: readonly string[] = ['eslint.config.ts', 'rslint.config.ts', '.oxlintrc.json'];
const OVERRIDDEN_FILE = 'packages/test/src/expect.ts';
const REPAIR_EXEMPTION_SOURCES: readonly string[] = Object.freeze([
  'packages/lint/src/catalogue/globs.ts',
  '.oxlintrc.json',
]);
const TYPES_ONLY_FILES: readonly string[] = Object.freeze([
  'packages/cli/src/repair-estree.ts',
  'packages/cli/src/tidy.ts',
]);
const COMPILER_VALUE_IMPORT = Object.freeze(/^import (?!type\b)[^;]*from 'typescript';/m);

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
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
      expect(textOf(config)).not.toContain(OVERRIDDEN_FILE);
    });
  }

  for (const source of REPAIR_EXEMPTION_SOURCES) {
    it(`[cli-repair-1] ${source} no longer exempts repair.ts from no-generic-error`, () => {
      expect(textOf(source)).not.toContain('packages/cli/src/repair.ts');
    });
  }

  for (const source of REPAIR_EXEMPTION_SOURCES) {
    it(`[rv-move-1] ${source} no longer exempts the moved release script from no-generic-error`, () => {
      expect(textOf(source)).not.toContain('tools/scripts/release-version.ts');
    });
  }

  for (const file of TYPES_ONLY_FILES) {
    it(`[cli-repair-2] ${file} takes only types from typescript`, () => {
      expect(textOf(file)).not.toMatch(COMPILER_VALUE_IMPORT);
    });
  }
});
