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
const EXEMPTION_SOURCES = Object.freeze(['packages/lint/src/catalogue/globs.ts', '.oxlintrc.json']);
const CODEMOD_MODULES = Object.freeze([
  'packages/cli/src/codemod.ts',
  'packages/cli/src/codemod-rules.ts',
]);
const MAX_MODULE_LINES = 400;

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

  for (const source of EXEMPTION_SOURCES) {
    it(`[codemod-pin-1] ${source} no longer exempts codemod.ts from no-generic-error`, () => {
      expect(textOf(source)).not.toContain('packages/cli/src/codemod.ts');
    });
  }

  for (const file of CODEMOD_MODULES) {
    it(`[codemod-pin-2] ${file} has at most 400 lines`, () => {
      expect(textOf(file).trimEnd().split('\n').length).toBeLessThanOrEqual(MAX_MODULE_LINES);
    });
  }
});
