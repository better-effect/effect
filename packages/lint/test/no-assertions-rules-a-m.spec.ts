import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, scanAssertions } from './support/assertion-findings.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const RULES = 'packages/lint/src/rules';
const PATTERNS: readonly string[] = [`${RULES}/[a-m]*.ts`, `${RULES}/[a-m]*/**/*.ts`];
const MIN_FILES = 100;

describe('no type assertion in the lint rules a to m', () => {
  it(
    '[NA-1] no type assertion is left in the rule files a to m',
    async () => {
      const { sites } = await scanAssertions(ROOT, PATTERNS);
      expect(sites).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[NA-2] [regression] the scan reads the folders it names and no others',
    async () => {
      const { files } = await scanAssertions(ROOT, PATTERNS);
      expect(files).toContain(`${RULES}/migrate-run.ts`);
      expect(files).toContain(`${RULES}/forward-signal/place.ts`);
      expect(files.filter((file) => /^[n-z]/.test(path.relative(RULES, file)))).toEqual([]);
      expect(files.length).toBeGreaterThan(MIN_FILES);
    },
    SCAN_TIMEOUT_MS,
  );
});
