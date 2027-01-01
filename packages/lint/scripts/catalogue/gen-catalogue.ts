import { causeOf, op, runMain } from '@better-effect/kernel';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { generateCatalogue, ruleFoldersWithRow } from '../../src/catalogue/generate.ts';

const writeCatalogue = async (): Promise<void> => {
  const rulesDir = path.resolve(import.meta.dirname, '../../src/rules');
  const ruleFolders = ruleFoldersWithRow(rulesDir);
  const text = await generateCatalogue({ root: rulesDir, ruleFolders });
  writeFileSync(path.resolve(import.meta.dirname, '../../src/catalogue/generated.ts'), text);
};

runMain(op('writeCatalogue')(writeCatalogue), {
  signals: [],
  report: (result) => {
    if (result.kind !== 'ok') process.stderr.write(`${String(causeOf(result))}\n`);
  },
});
