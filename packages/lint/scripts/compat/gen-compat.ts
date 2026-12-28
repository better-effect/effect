import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { generateCompat, markerIDsIn } from '../../src/compat/generate.ts';
import { compatTable } from '../../src/compat/table.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const SOURCE_ROOT = path.join(ROOT, 'packages/lint/src');
const GENERATED_FILE = path.join(SOURCE_ROOT, 'compat/generated.ts');
const GUIDE_FILE = path.join(ROOT, 'docs/migration/effect-to-better-effect.md');
const GUIDE_START = '<!-- generated:compat -->';
const GUIDE_END = '<!-- /generated:compat -->';

function markerIDsInSources(): readonly string[] {
  return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith(`compat${path.sep}`))
    .toSorted()
    .flatMap((file) => markerIDsIn(readFileSync(path.join(SOURCE_ROOT, file), 'utf8')));
}

function generate(): void {
  const output = generateCompat({
    rows: compatTable(),
    handWrittenIds: ALL_ROWS.map((row) => row.id),
    markerIds: markerIDsInSources(),
  });
  const guide = readFileSync(GUIDE_FILE, 'utf8');
  const region = /<!-- generated:compat -->[\s\S]*?<!-- \/generated:compat -->/u;
  if (!region.test(guide)) {
    process.stderr.write('the migration guide has no compat generation markers\n');
    process.exitCode = 1;
    return;
  }
  const nextGuide = guide.replace(region, `${GUIDE_START}\n${output.guideBlock}\n${GUIDE_END}`);
  writeFileSync(GENERATED_FILE, output.generated);
  writeFileSync(GUIDE_FILE, nextGuide);
}

try {
  generate();
} catch (error) {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
}
