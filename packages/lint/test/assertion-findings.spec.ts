import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ASSERTION_RULE, SCAN_TIMEOUT_MS, scanAssertions } from './support/assertion-findings.ts';

const root = mkdtempSync(path.join(tmpdir(), 'assertions-'));
const SOURCE_PATTERN = ['src/**/*.ts'];

function write(name: string, text: string): void {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('scanAssertions', () => {
  it(
    '[AF-1] [regression] scanAssertions reports as, angle-bracket and double assertions with file, line and column',
    async () => {
      write(
        'src/x.ts',
        [
          "export const a = JSON.parse('1') as number;",
          "export const b = <number>JSON.parse('1');",
          "export const c = JSON.parse('1') as unknown as string;",
          '',
        ].join('\n'),
      );
      const scan = await scanAssertions(root, SOURCE_PATTERN);
      expect(scan.files).toStrictEqual(['src/x.ts']);
      expect(scan.sites).toStrictEqual([
        'src/x.ts:1:18',
        'src/x.ts:2:18',
        'src/x.ts:3:18',
        'src/x.ts:3:18',
      ]);
      expect(ASSERTION_RULE).toBe('@typescript-eslint/consistent-type-assertions');
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[AF-2] [regression] scanAssertions passes as const and satisfies',
    async () => {
      write(
        'src/allowed/y.ts',
        [
          "export const names = ['a', 'b'] as const;",
          'export const limits = { max: 3 } satisfies { max: number };',
          "export { names as aliases } from './y.ts';",
          '',
        ].join('\n'),
      );
      const scan = await scanAssertions(root, ['src/allowed/**/*.ts']);
      expect(scan.files).toStrictEqual(['src/allowed/y.ts']);
      expect(scan.sites).toStrictEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[AF-3] [regression] a pattern that matches no file gives no file and no site',
    async () => {
      const scan = await scanAssertions(root, ['nowhere/**/*.ts']);
      expect(scan).toStrictEqual({ files: [], sites: [] });
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[AF-4] [regression] a file that does not parse is a site, never a clean file',
    async () => {
      write('src/broken/z.ts', 'export const = ;\n');
      const scan = await scanAssertions(root, ['src/broken/**/*.ts']);
      expect(scan.files).toStrictEqual(['src/broken/z.ts']);
      expect(scan.sites).toHaveLength(1);
      expect(scan.sites[0]).toMatch(/^src\/broken\/z\.ts:\d+:\d+ parse$/);
    },
    SCAN_TIMEOUT_MS,
  );
});
