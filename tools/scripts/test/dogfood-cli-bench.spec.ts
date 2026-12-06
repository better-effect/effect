import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS: readonly string[] = [
  'packages/cli/src/bench-command.ts',
  'packages/cli/src/bench/bundle.ts',
  'packages/cli/src/bench/driver.ts',
  'packages/cli/src/bench/entry.ts',
  'packages/cli/src/bench/fakes-http.ts',
  'packages/cli/src/bench/runtime.ts',
  'packages/cli/src/bench/types.ts',
];

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/cli-bench', () => {
  for (const target of TARGETS) {
    it(
      `[new] ${target} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(target)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
});
