import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { compatTable } from '../../src/compat/table.ts';
import { generateCompat, markerIDsIn } from '../../src/compat/generate.ts';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const SOURCE_ROOT = path.join(PACKAGE_ROOT, 'src');
const GENERATED = path.join(SOURCE_ROOT, 'compat/generated.ts');
const GUIDE = path.join(REPO_ROOT, 'docs/migration/effect-to-better-effect.md');

function markerIdsInSources(): readonly string[] {
  return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith(`compat${path.sep}`))
    .toSorted()
    .flatMap((file) => markerIDsIn(readFileSync(path.join(SOURCE_ROOT, file), 'utf8')));
}

function writeOutputs(): void {
  const output = generateCompat({
    rows: compatTable(),
    handWrittenIds: ALL_ROWS.map((row) => row.id),
    markerIds: markerIdsInSources(),
  });
  const guide = readFileSync(GUIDE, 'utf8');
  const marker = /<!-- generated:compat -->\n[\s\S]*?<!-- \/generated:compat -->/u;
  if (!marker.test(guide)) throw new Error('the migration guide has no generated:compat block');
  writeFileSync(GENERATED, output.generated);
  writeFileSync(
    GUIDE,
    guide.replace(
      marker,
      `<!-- generated:compat -->\n${output.guideBlock}<!-- /generated:compat -->`,
    ),
  );
}

try {
  writeOutputs();
} catch (error) {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
}
