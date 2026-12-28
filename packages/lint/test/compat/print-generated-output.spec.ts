import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { generateCompat } from '../../src/compat/generate.ts';
import { compatTable } from '../../src/compat/table.ts';
import { describe, expect, it } from '@rstest/core';

describe('temporary compat generation output', () => {
  it('prints the generated file and migration guide block for copying', () => {
    const output = generateCompat({
      rows: compatTable(),
      handWrittenIds: ALL_ROWS.map((row) => row.id),
      markerIds: [],
    });
    process.stdout.write(`${output.generated}\n---GUIDE-BLOCK---\n${output.guideBlock}\n`);
    expect(true).toBe(false);
  });
});
