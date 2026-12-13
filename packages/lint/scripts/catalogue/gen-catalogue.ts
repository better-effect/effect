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

writeCatalogue().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
