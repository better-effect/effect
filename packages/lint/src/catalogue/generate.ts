import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALL_ROWS as LEGACY_ROWS } from './rows.ts';

export interface GenerateOptions {
  readonly root: string;
  readonly ruleFolders: readonly string[];
}

const camelFolderName = (folder: string): string =>
  folder
    .split('-')
    .map((part, at) => (at === 0 ? part : `${part.charAt(0).toUpperCase()}${part.slice(1)}`))
    .join('');

const rowNameOf = (folder: string): string => `${camelFolderName(folder)}Row`;

const rowIdOf = (module: unknown): string | undefined => {
  if (typeof module !== 'object' || module === null) return undefined;
  const row: unknown = Reflect.get(module, 'row');
  if (typeof row !== 'object' || row === null) return undefined;
  const id: unknown = Reflect.get(row, 'id');
  return typeof id === 'string' ? id : undefined;
};

const legacySource = 'rows.ts';

export function ruleFoldersWithRow(rulesDir: string): readonly string[] {
  return readdirSync(rulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(rulesDir, entry.name, 'row.ts')))
    .map((entry) => entry.name)
    .toSorted();
}

export async function generateCatalogue(options: GenerateOptions): Promise<string> {
  const sources = new Map<string, string>();
  for (const legacy of LEGACY_ROWS) sources.set(legacy.id, legacySource);
  const imports: string[] = [];
  const rowNames: string[] = [];
  for (const folder of [...options.ruleFolders].toSorted()) {
    const rowFile = path.join(options.root, folder, 'row.ts');
    if (!existsSync(rowFile)) {
      return Promise.reject(new TypeError(`rule folder ${folder} has no row.ts; add row.ts to it`));
    }
    const loaded: unknown = await import(pathToFileURL(rowFile).href);
    const id = rowIdOf(loaded);
    if (id === undefined) {
      return Promise.reject(new TypeError(`rule folder ${folder} exports no row with an id`));
    }
    const taken = sources.get(id);
    if (taken !== undefined) {
      return Promise.reject(
        new TypeError(`duplicate catalogue row id ${id}: ${taken} and ${folder}`),
      );
    }
    sources.set(id, folder);
    const name = rowNameOf(folder);
    imports.push(`import { row as ${name} } from '../rules/${folder}/row.ts';`);
    rowNames.push(name);
  }
  const rows = rowNames.length === 0 ? '...LEGACY_ROWS' : `...LEGACY_ROWS, ${rowNames.join(', ')}`;
  const lines = [
    `import type { CatalogueRow } from '../catalogue.ts';`,
    `import { ALL_ROWS as LEGACY_ROWS } from './rows.ts';`,
    `import { deepFreeze } from './internal-settings.ts';`,
    ...imports,
    ``,
    `export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze(deepFreeze<readonly CatalogueRow[]>([${rows}]));`,
  ];
  return `${lines.join('\n')}\n`;
}
