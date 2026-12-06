import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const CONVERTED = Object.freeze(['packages/cli/src/check.ts']);
const EXEMPTION_LISTED = Object.freeze([
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/dist-scan.ts',
]);
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const TARGETS = Object.freeze([
  'packages/cli/src/check/airlocks.ts',
  'packages/cli/src/check/configs.ts',
  'packages/cli/src/check/dep-names.ts',
  'packages/cli/src/check/fix-messages.ts',
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/check/jscpd.ts',
  'packages/cli/src/check/lint.ts',
  'packages/cli/src/check/lockfile.ts',
  'packages/cli/src/check/package-json.ts',
  'packages/cli/src/dist-scan.ts',
]);

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function findingsOf(target: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, target], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/cli-check', () => {
  for (const target of CONVERTED) {
    it(
      `[regression] ${target} keeps no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(target)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
  for (const target of TARGETS) {
    it(
      `[new] ${target} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(target)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
  it('[new] the dist-scan target of every project runs node with the source condition', () => {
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
    it(`[new] eslint.config.ts no longer exempts ${file} from no-generic-error`, () => {
      expect(textOf('eslint.config.ts')).not.toContain(`'${file}'`);
    });
  }
});
