import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { generateCompat, markerIDsIn } from '../../src/compat/generate.ts';
import { compatTable } from '../../src/compat/table.ts';

it('prints the current compat generator output', () => {
  const sourceRoot = path.resolve(import.meta.dirname, '../../src');
  const markerIds = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith(`compat${path.sep}`))
    .toSorted()
    .flatMap((file) => markerIDsIn(readFileSync(path.join(sourceRoot, file), 'utf8')));
  const output = generateCompat({
    rows: compatTable(),
    handWrittenIds: ALL_ROWS.map((row) => row.id),
    markerIds,
  });
  process.stdout.write(
    `\n---GENERATED-BEGIN---\n${output.generated}\n---GUIDE-BEGIN---\n${output.guideBlock}\n---GUIDE-END---\n`,
  );
  expect(output.generated).not.toBe('');
});
