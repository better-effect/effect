import { join, posix } from 'node:path';
import { durationTemplate } from './templates/duration.ts';
import { flipTemplate } from './templates/flip.ts';
import { lambdaTemplate } from './templates/lambda.ts';
import { logTemplate } from './templates/log.ts';
import { mainTemplate } from './templates/main.ts';
import { sqlTemplate } from './templates/sql.ts';
import { unknownTemplate } from './templates/unknown.ts';
import type { Ports } from './ports.ts';
import type {
  GeneratedFile,
  GeneratedModuleId,
  ImportExtension,
  ImportStyle,
  ProjectInfo,
} from './types.ts';

/** A generated module: where it goes and the TypeScript source text written there. */
export interface Template {
  /** Path relative to the project root. */
  readonly path: GeneratedModuleId;
  text(options: { readonly importStyle: ImportStyle; readonly extension: ImportExtension }): string;
}

/** Template per generated module id. */
export const TEMPLATES: Readonly<Record<GeneratedModuleId, Template>> = {
  'airlocks/unknown.ts': unknownTemplate,
  'src/migrated/flip.ts': flipTemplate,
  'src/migrated/duration.ts': durationTemplate,
  'src/migrated/log.ts': logTemplate,
  'airlocks/lambda.ts': lambdaTemplate,
  'airlocks/main.ts': mainTemplate,
  'airlocks/sql-failures.ts': sqlTemplate('sql-failures'),
  'airlocks/pg.ts': sqlTemplate('pg'),
  'airlocks/mysql.ts': sqlTemplate('mysql'),
  'airlocks/sqlite.ts': sqlTemplate('sqlite'),
};

const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"]+)\1/g;
const SOURCE_EXTENSION = /\.(?:ts|mts|js|mjs)$/;

function templateIds(): readonly GeneratedModuleId[] {
  const ids: GeneratedModuleId[] = [];
  for (const template of Object.values(TEMPLATES)) ids.push(template.path);
  return ids;
}

/** Project-relative module paths (extension `.ts`) that the relative imports of one file point at. */
function importedPaths(file: string, text: string): readonly string[] {
  const found: string[] = [];
  for (const match of text.matchAll(IMPORT_SPECIFIER)) {
    const specifier = match[2];
    if (specifier === undefined) continue;
    const resolved = posix.normalize(posix.join(posix.dirname(file), specifier));
    found.push(`${resolved.replace(SOURCE_EXTENSION, '')}.ts`);
  }
  return found;
}

function textOfModule(id: GeneratedModuleId, project: ProjectInfo): string {
  return TEMPLATES[id].text({ importStyle: project.importStyle, extension: project.extension });
}

function isModuleId(path: string): path is GeneratedModuleId {
  return Object.hasOwn(TEMPLATES, path);
}

function addTemplateImports(wanted: Set<GeneratedModuleId>, project: ProjectInfo): void {
  for (const id of wanted) {
    for (const path of importedPaths(id, textOfModule(id, project))) {
      if (isModuleId(path)) wanted.add(path);
    }
  }
}

/** Writes every template module that the migrated files import and that does not exist yet; never overwrites. */
export async function generateModules(
  project: ProjectInfo,
  migratedFiles: readonly string[],
  ports: Ports,
): Promise<readonly GeneratedFile[]> {
  const wanted = new Set<GeneratedModuleId>();
  for (const file of migratedFiles) {
    const text = await ports.fs.readText(join(project.cwd, file));
    for (const path of importedPaths(file, text)) {
      if (isModuleId(path)) wanted.add(path);
    }
  }
  addTemplateImports(wanted, project);
  const result: GeneratedFile[] = [];
  for (const id of templateIds()) {
    if (!wanted.has(id)) continue;
    const target = join(project.cwd, id);
    if (await ports.fs.exists(target)) {
      result.push({ module: id, path: id, status: 'present' });
      continue;
    }
    await ports.fs.writeText(target, textOfModule(id, project));
    result.push({ module: id, path: id, status: 'written' });
  }
  return result;
}
