import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const SOURCE = 'packages/cli/src/deps.ts';
const TARGETS: readonly (readonly [string, string])[] = Object.freeze([
  ['[new]', SOURCE],
  ['[regression]', 'packages/cli/test/deps.spec.ts'],
]);
const CLEAN_CONFIGS: readonly string[] = Object.freeze(['eslint.config.ts', 'rslint.config.ts']);

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

describe('dogfood/cli-deps', () => {
  for (const [tag, file] of TARGETS) {
    it(
      `${tag} ${file} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(file)).toEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }

  it(`[new] .oxlintrc.json does not list ${SOURCE}`, () => {
    expect(textOf('.oxlintrc.json')).not.toContain(SOURCE);
  });

  for (const config of CLEAN_CONFIGS) {
    it(`[regression] ${config} does not list ${SOURCE}`, () => {
      expect(textOf(config)).not.toContain(SOURCE);
    });
  }
});
