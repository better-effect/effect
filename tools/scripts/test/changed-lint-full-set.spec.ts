import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const CASE_TIMEOUT_MS = 240_000;
const QUOTED_DIRECTIVE = '// eslint-disable-next-line no-eval';
const STRING_FILE = 'tools/scripts/test/changed-lint-full-set.spec.ts';
const COMMENT_FILE = 'tools/lint-fixtures/clean/next-line-disable.ts';

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('full-set-findings inline disable check', () => {
  it(
    '[FSF-01] a directive spelled only in a string literal is not reported',
    () => {
      expect(readFileSync(path.join(ROOT, STRING_FILE), 'utf8')).toContain(QUOTED_DIRECTIVE);
      expect(findingsOf(STRING_FILE)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[FSF-02] [regression] a real disable directive comment is reported',
    () => {
      expect(findingsOf(COMMENT_FILE)).toContain(`${COMMENT_FILE} inline disable`);
    },
    CASE_TIMEOUT_MS,
  );
});
