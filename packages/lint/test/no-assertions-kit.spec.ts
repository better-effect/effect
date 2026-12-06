import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, scanAssertions } from './support/assertion-findings.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SOURCE = 'packages/lint/src';
const PATTERNS: readonly string[] = [
  `${SOURCE}/*.ts`,
  `${SOURCE}/kit/**/*.ts`,
  `${SOURCE}/catalogue/**/*.ts`,
  `${SOURCE}/mapping/**/*.ts`,
];
const NAMED_FILES: readonly string[] = [
  `${SOURCE}/presets.ts`,
  `${SOURCE}/kit/ast.ts`,
  `${SOURCE}/catalogue/rows.ts`,
  `${SOURCE}/mapping/seed.ts`,
];

describe('no type assertion in the kit, catalogue, mapping and root modules', () => {
  it(
    '[NA-1] no type assertion is left in the kit, catalogue, mapping and root modules',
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
      for (const named of NAMED_FILES) expect(files).toContain(named);
      expect(files.filter((file) => file.startsWith(`${SOURCE}/rules/`))).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
