import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS: readonly string[] = [
  'packages/test/src/expect.ts',
  'packages/test/src/airlocks/expect.ts',
];
const LINT_CONFIGS: readonly string[] = ['eslint.config.ts', 'rslint.config.ts', '.oxlintrc.json'];
const OVERRIDDEN_FILE = 'packages/test/src/expect.ts';

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/test-expect', () => {
  for (const file of TARGETS) {
    it(
      `[new] ${file} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(file)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }

  for (const config of LINT_CONFIGS) {
    it(`[new] ${config} holds no per-file override for the converted assertion helper`, () => {
      expect(readFileSync(path.join(ROOT, config), 'utf8')).not.toContain(OVERRIDDEN_FILE);
    });
  }
});
