import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS: readonly string[] = [
  'packages/schedule/src/retry.ts',
  'packages/schedule/src/index.ts',
];

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/schedule-retry', () => {
  for (const file of TARGETS) {
    it(
      `[new] ${file} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(file)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
});
