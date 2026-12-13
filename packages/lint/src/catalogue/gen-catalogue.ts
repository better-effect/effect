import { writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { generateCatalogue, ruleFoldersWithRow } from './generate.ts';

const writeCatalogue = async (): Promise<void> => {
  const rulesDir = path.resolve(import.meta.dirname, '../rules');
  const ruleFolders = ruleFoldersWithRow(rulesDir);
  const text = await generateCatalogue({ root: rulesDir, ruleFolders });
  writeFileSync(path.resolve(import.meta.dirname, 'generated.ts'), text);
};

writeCatalogue().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
