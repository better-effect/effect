import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS: readonly string[] = [
  'packages/core/src/idempotent.ts',
  'packages/core/src/provide.ts',
  'packages/core/src/recover.ts',
  'packages/core/src/shield.ts',
  'packages/core/src/transform.ts',
];

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/core-layer-1', () => {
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
