import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { generateCompat, markerIDsIn } from '../../src/compat/generate.ts';
import { compatTable } from '../../src/compat/table.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..');
const SOURCE_ROOT = path.join(PACKAGE_ROOT, 'src');
const GENERATED = path.join(SOURCE_ROOT, 'compat/generated.ts');
const GUIDE = path.resolve(PACKAGE_ROOT, '../../docs/migration/effect-to-better-effect.md');
const OPEN = '<!-- generated:compat -->\n';
const CLOSE = '<!-- /generated:compat -->';

const markerIDsOfSources = (): readonly string[] =>
  readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith(`compat${path.sep}`))
    .toSorted()
    .flatMap((file) => markerIDsIn(readFileSync(path.join(SOURCE_ROOT, file), 'utf8')));

const withBlock = (guide: string, block: string): string => {
  const open = guide.indexOf(OPEN);
  const close = guide.indexOf(CLOSE);
  const single = guide.lastIndexOf(OPEN) === open && guide.lastIndexOf(CLOSE) === close;
  if (open < 0 || close < open || !single) {
    return panic(
      new TypeError(`${GUIDE} needs one generated:compat marker pair, the open marker first`),
    );
  }
  return `${guide.slice(0, open + OPEN.length)}${block}${guide.slice(close)}`;
};

const writeCompat = (): void => {
  const output = generateCompat({
    rows: compatTable(),
    handWrittenIds: ALL_ROWS.map((row) => row.id),
    markerIds: markerIDsOfSources(),
  });
  const guide = withBlock(readFileSync(GUIDE, 'utf8'), output.guideBlock);
  writeFileSync(GENERATED, output.generated);
  writeFileSync(GUIDE, guide);
};

writeCompat();
