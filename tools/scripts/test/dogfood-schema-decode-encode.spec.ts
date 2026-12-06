import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const TARGETS: readonly (readonly [string, string])[] = [
  ['[new]', 'packages/schema/src/encode.ts'],
  ['[new]', 'packages/schema/src/internal.ts'],
  ['[new]', 'packages/schema/src/index.ts'],
  ['[new]', 'packages/schema/src/types.ts'],
  ['[regression]', 'packages/schema/src/decode.ts'],
];

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('dogfood/schema-decode-encode', () => {
  for (const [label, file] of TARGETS) {
    it(
      `${label} ${file} has no finding under the full rule set and no inline disable`,
      () => {
        expect(findingsOf(file)).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }
});
