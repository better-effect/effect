import { join, posix } from 'node:path';
import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { preProcessFile } from 'typescript';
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
import { withVersionLine } from './template-version.ts';
import { airlockPlacementOf, airlockSpecifier } from './init/placement.ts';
import type { AirlockPlacement } from './init/placement.ts';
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
  for (const { specifier } of importSites(text)) {
    if (!specifier.startsWith('.')) continue;
    const resolved = posix.normalize(posix.join(posix.dirname(file), specifier));
    found.push(`${resolved.replace(SOURCE_EXTENSION, '')}.ts`);
  }
  return found;
}

function importedAirlock(
  file: string,
  specifier: string,
  placement: AirlockPlacement,
): GeneratedModuleId | undefined {
  const resolved = (
    specifier.startsWith('.')
      ? posix.normalize(posix.join(posix.dirname(file), specifier))
      : specifier
  ).replace(SOURCE_EXTENSION, '');
  return templateIDs().find((id) => isAirlockImport(resolved, id, placement));
}

function isAirlockImport(
  resolved: string,
  id: GeneratedModuleId,
  placement: AirlockPlacement,
): boolean {
  if (!id.startsWith('airlocks/')) return false;
  const module = id.slice('airlocks/'.length, -'.ts'.length);
  if (resolved === `airlocks/${module}` || resolved === `${placement.moduleFolder}/${module}`) {
    return true;
  }
  return (
    placement.kind === 'library' &&
    placement.name !== undefined &&
    resolved === `${placement.name}/${module}`
  );
}

function textRange(text: string, start: number, end: number): { start: number; end: number } {
  return text[start] === "'" || text[start] === '"'
    ? { start: start + 1, end: end + 1 }
    : { start, end };
}

function importExtension(specifier: string, fallback: ImportExtension): ImportExtension {
  if (specifier.endsWith('.js')) return '.js';
  if (specifier.endsWith('.ts')) return '.ts';
  return fallback;
}

function replaceImports(
  file: string,
  text: string,
  placement: AirlockPlacement,
  extension: ProjectInfo['extension'],
): string {
  if (placement.kind !== 'library') return text;
  const edits = importSites(text)
    .flatMap(({ specifier, start, end }) => {
      const id = importedAirlock(file, specifier, placement);
      if (id === undefined) return [];
      const module = id.slice('airlocks/'.length, -'.ts'.length);
      const style = importExtension(specifier, extension);
      const replacement = airlockSpecifier(placement, file, module, style);
      if (replacement === specifier) return [];
      return [{ ...textRange(text, start, end), replacement }];
    })
    .toSorted((left, right) => right.start - left.start);
  let next = text;
  for (const edit of edits)
    next = `${next.slice(0, edit.start)}${edit.replacement}${next.slice(edit.end)}`;
  return next;
}

export function importSites(
  text: string,
): readonly { readonly specifier: string; readonly start: number; readonly end: number }[] {
  return preProcessFile(text, true, true).importedFiles.map((item) => ({
    specifier: item.fileName,
    start: item.pos,
    end: item.end,
  }));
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
  const placement = await operationValue(airlockPlacementOf(project, ports));
  const wanted = new Set<GeneratedModuleId>();
  for (const file of migratedFiles) {
    const text = await ports.fs.readText(join(project.cwd, file));
    for (const path of importedPaths(file, text)) {
      if (isModuleID(path)) wanted.add(path);
    }
    addWantedFromImports(wanted, file, text, placement);
  }
  addTemplateImports(wanted, project);
  const result = await writeGeneratedModules(project, wanted, placement, ports);
  if (placement.kind === 'library') {
    await rewriteMigratedImports(project, migratedFiles, placement, ports);
  }
  return result;
}

function addWantedFromImports(
  wanted: Set<GeneratedModuleId>,
  file: string,
  text: string,
  placement: AirlockPlacement,
): void {
  for (const { specifier } of importSites(text)) {
    const path = importedAirlock(file, specifier, placement);
    if (path !== undefined) wanted.add(path);
  }
}

async function writeGeneratedModules(
  project: ProjectInfo,
  wanted: ReadonlySet<GeneratedModuleId>,
  placement: AirlockPlacement,
  ports: Ports,
): Promise<readonly GeneratedFile[]> {
  const result: GeneratedFile[] = [];
  for (const id of templateIDs()) {
    if (!wanted.has(id)) continue;
    const targetPath = id.startsWith('airlocks/')
      ? `${placement.moduleFolder}/${id.slice('airlocks/'.length)}`
      : id;
    const target = join(project.cwd, targetPath);
    if (await ports.fs.exists(target)) {
      result.push({ module: id, path: targetPath, status: 'present' });
      continue;
    }
    const text = textOfModule(id, project);
    await ports.fs.writeText(target, id.startsWith('airlocks/') ? withVersionLine(id, text) : text);
    result.push({ module: id, path: targetPath, status: 'written' });
  }
  return result;
}

async function rewriteMigratedImports(
  project: ProjectInfo,
  files: readonly string[],
  placement: AirlockPlacement,
  ports: Ports,
): Promise<void> {
  for (const file of files) {
    const path = join(project.cwd, file);
    const before = await ports.fs.readText(path);
    const after = replaceImports(file, before, placement, project.extension);
    if (after !== before) await ports.fs.writeText(path, after);
  }
}

export async function operationValue<Value>(operation: Op<Value>): Promise<Value> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(causeOf(result));
}
