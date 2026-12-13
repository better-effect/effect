import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { generateCatalogue, ruleFoldersWithRow } from './generate.ts';

const rulesDir = path.resolve(import.meta.dirname, '../rules');
const ruleFolders = ruleFoldersWithRow(rulesDir);
const text = await generateCatalogue({ root: rulesDir, ruleFolders });
writeFileSync(path.resolve(import.meta.dirname, 'generated.ts'), text);
