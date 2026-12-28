import { join, posix } from 'node:path';
import { durationTemplate } from './templates/duration.ts';
import { flipTemplate } from './templates/flip.ts';
import { fsTemplate } from './templates/fs.ts';
import { httpTemplate } from './templates/http.ts';
import { lambdaTemplate } from './templates/lambda.ts';
import { logTemplate } from './templates/log.ts';
import { mainTemplate } from './templates/main.ts';
import { sqlTemplate } from './templates/sql.ts';
import { transactionTemplate } from './templates/transaction.ts';
import { unknownTemplate } from './templates/unknown.ts';
import { hashRingTemplate } from './templates/hash-ring.ts';
import { eventLogTemplate } from './templates/event-log.ts';
import { bunSqliteTemplate } from './templates/bun-sqlite.ts';
import { withVersionLine } from './template-version.ts';
import type { Ports } from './ports.ts';
import type {
  GeneratedFile,
  GeneratedModuleId,
  ImportExtension,
  ImportStyle,
  ProjectInfo,
} from './types.ts';

export interface Template {
  readonly path: GeneratedModuleId;
  text: (options: {
    readonly importStyle: ImportStyle;
    readonly extension: ImportExtension;
  }) => string;
}

export const TEMPLATES: Readonly<Record<GeneratedModuleId, Template>> = Object.freeze({
  'airlocks/unknown.ts': unknownTemplate,
  'src/migrated/flip.ts': flipTemplate,
  'src/migrated/duration.ts': durationTemplate,
  'src/migrated/log.ts': logTemplate,
  'src/migrated/hash-ring.ts': hashRingTemplate,
  'src/migrated/event-log.ts': eventLogTemplate,
  'src/migrated/bun-sqlite.ts': bunSqliteTemplate,
  'airlocks/lambda.ts': lambdaTemplate,
  'airlocks/main.ts': mainTemplate,
  'airlocks/http.ts': httpTemplate,
  'airlocks/sql-failures.ts': Object.freeze(sqlTemplate('sql-failures')),
  'airlocks/pg.ts': Object.freeze(sqlTemplate('pg')),
  'airlocks/mysql.ts': Object.freeze(sqlTemplate('mysql')),
  'airlocks/sqlite.ts': Object.freeze(sqlTemplate('sqlite')),
  'airlocks/kysely.ts': Object.freeze(transactionTemplate('kysely')),
  'airlocks/drizzle.ts': Object.freeze(transactionTemplate('drizzle')),
  'airlocks/fs.ts': fsTemplate,
});

const SOURCE_EXTENSION = Object.freeze(/\.(?:ts|mts|js|mjs)$/);

function templateIDs(): readonly GeneratedModuleId[] {
  const ids: GeneratedModuleId[] = [];
  for (const template of Object.values(TEMPLATES)) ids.push(template.path);
  return ids;
}

function importedPaths(file: string, text: string): readonly string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"]+)\1/g)) {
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

function isModuleID(path: string): path is GeneratedModuleId {
  return Object.hasOwn(TEMPLATES, path);
}

function addTemplateImports(wanted: Set<GeneratedModuleId>, project: ProjectInfo): void {
  for (const id of wanted) {
    for (const path of importedPaths(id, textOfModule(id, project))) {
      if (isModuleID(path)) wanted.add(path);
    }
  }
}

export async function generateModules(
  project: ProjectInfo,
  migratedFiles: readonly string[],
  ports: Ports,
): Promise<readonly GeneratedFile[]> {
  const wanted = new Set<GeneratedModuleId>();
  for (const file of migratedFiles) {
    const text = await ports.fs.readText(join(project.cwd, file));
    for (const path of importedPaths(file, text)) {
      if (isModuleID(path)) wanted.add(path);
    }
  }
  addTemplateImports(wanted, project);
  const result: GeneratedFile[] = [];
  for (const id of templateIDs()) {
    if (!wanted.has(id)) continue;
    const target = join(project.cwd, id);
    if (await ports.fs.exists(target)) {
      result.push({ module: id, path: id, status: 'present' });
      continue;
    }
    const text = textOfModule(id, project);
    await ports.fs.writeText(target, id.startsWith('airlocks/') ? withVersionLine(id, text) : text);
    result.push({ module: id, path: id, status: 'written' });
  }
  return result;
}
