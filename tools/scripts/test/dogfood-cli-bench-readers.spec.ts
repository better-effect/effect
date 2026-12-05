import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS = Object.freeze([
  'packages/cli/src/bench/stats.ts',
  'packages/cli/src/bench/tests-assertions.ts',
  'packages/cli/src/bench/tests-read.ts',
  'packages/cli/src/bench/tests.ts',
  'packages/cli/src/bench/typecheck.ts',
]);

describe('dogfood/cli-bench-readers', () => {
  for (const target of TARGETS) {
    it(
      `[new] ${target} has no finding under the full rule set and no inline disable`,
      () => {
        const stdout = execFileSync(process.execPath, [HELPER, target], {
          cwd: ROOT,
          encoding: 'utf8',
        });
        expect(JSON.parse(stdout)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
});
