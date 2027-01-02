import { join, posix } from 'node:path';
import { causeOf, NamedError, op, panic, run, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { encodedSpecifier, importSites } from './airlock-imports.ts';
import { refusalOfCreate } from './bridge.ts';
import { isMissingPath } from './node-support.ts';
import { durationTemplate } from './templates/duration.ts';
import { flipTemplate } from './templates/flip.ts';
import { fsTemplate } from './templates/fs.ts';
import { httpTemplate } from './templates/http.ts';
import { httpResponseTemplate } from './templates/http-response.ts';
import { lambdaTemplate } from './templates/lambda.ts';
import { logTemplate } from './templates/log.ts';
import { mainTemplate } from './templates/main.ts';
import { policiesImportOf, policiesTemplate } from './templates/policies.ts';
import { sqlTemplate } from './templates/sql.ts';
import { transactionGuardTemplate } from './templates/transaction-guard.ts';
import { transactionTemplate } from './templates/transaction.ts';
import { unknownTemplate } from './templates/unknown.ts';
import { hashRingTemplate } from './templates/hash-ring.ts';
import { sseTemplate } from './templates/sse.ts';
import { eventLogTemplate } from './templates/event-log.ts';
import { bunSqliteTemplate } from './templates/bun-sqlite.ts';
import { poolTemplate } from './templates/pool.ts';
import { entityRegistryTemplate } from './templates/entity-registry.ts';
import { hasVersionLine, withVersionLine } from './template-version.ts';
import {
  ROOT_AIRLOCKS,
  airlockSpecifier,
  generatedPath,
  readAirlockPlacement,
} from './init/placement.ts';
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
    readonly policiesImport?: './policies' | '../src/policies';
  }) => string;
}

export const TEMPLATES: Readonly<Record<GeneratedModuleId, Template>> = Object.freeze({
  'airlocks/unknown.ts': unknownTemplate,
  'src/migrated/flip.ts': flipTemplate,
  'src/migrated/duration.ts': durationTemplate,
  'src/migrated/log.ts': logTemplate,
  'src/migrated/hash-ring.ts': hashRingTemplate,
  'src/migrated/sse.ts': sseTemplate,
  'src/migrated/event-log.ts': eventLogTemplate,
  'src/migrated/bun-sqlite.ts': bunSqliteTemplate,
  'src/migrated/pool.ts': poolTemplate,
  'src/migrated/entity-registry.ts': entityRegistryTemplate,
  'airlocks/lambda.ts': lambdaTemplate,
  'airlocks/main.ts': mainTemplate,
  'airlocks/http.ts': httpTemplate,
  'src/http-response.ts': httpResponseTemplate,
  'airlocks/sql-failures.ts': Object.freeze(sqlTemplate('sql-failures')),
  'airlocks/pg.ts': Object.freeze(sqlTemplate('pg')),
  'airlocks/mysql.ts': Object.freeze(sqlTemplate('mysql')),
  'airlocks/sqlite.ts': Object.freeze(sqlTemplate('sqlite')),
  'airlocks/mssql.ts': Object.freeze(sqlTemplate('mssql')),
  'airlocks/transaction-guard.ts': transactionGuardTemplate,
  'airlocks/kysely.ts': Object.freeze(transactionTemplate('kysely')),
  'airlocks/drizzle.ts': Object.freeze(transactionTemplate('drizzle')),
  'airlocks/fs.ts': fsTemplate,
  'airlocks/policies.ts': policiesTemplate,
});

const SOURCE_EXTENSION = Object.freeze(/\.(?:ts|mts|js|mjs)$/);

function templateIDs(): readonly GeneratedModuleId[] {
  const ids: GeneratedModuleId[] = [];
  for (const template of Object.values(TEMPLATES)) {
    if (template.path !== policiesTemplate.path) ids.push(template.path);
  }
  return ids;
}

function importedPaths(file: string, text: string): readonly string[] {
  const found: string[] = [];
  for (const { specifier } of importSites(file, text)) {
    if (!/^\.\.?\//u.test(specifier)) continue;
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
  const relative = /^\.\.?\//u.test(specifier);
  const resolved = (
    relative ? posix.normalize(posix.join(posix.dirname(file), specifier)) : specifier
  ).replace(SOURCE_EXTENSION, '');
  return templateIDs().find((id) => isAirlockImport(resolved, relative, id, placement));
}

function isAirlockImport(
  resolved: string,
  relative: boolean,
  id: GeneratedModuleId,
  placement: AirlockPlacement,
): boolean {
  if (!id.startsWith('airlocks/')) return false;
  const module = id.slice('airlocks/'.length, -'.ts'.length);
  if (relative) {
    return resolved === `airlocks/${module}` || resolved === `${placement.moduleFolder}/${module}`;
  }
  return (
    placement.kind === 'library' &&
    placement.name !== undefined &&
    resolved === `${placement.name}/${module}`
  );
}

function importExtension(specifier: string, fallback: ImportExtension): ImportExtension {
  if (specifier.endsWith('.js')) return '.js';
  if (specifier.endsWith('.ts')) return '.ts';
  return fallback;
}

function isRootReference(file: string, specifier: string, id: GeneratedModuleId): boolean {
  if (!/^\.\.?\//u.test(specifier)) return false;
  const path = posix.join(posix.dirname(file), specifier);
  return `${path.replace(SOURCE_EXTENSION, '')}.ts` === id;
}

function replaceImports(
  file: string,
  text: string,
  placement: AirlockPlacement,
  extension: ProjectInfo['extension'],
): string {
  if (placement.kind !== 'library') return text;
  const edits = importSites(file, text)
    .flatMap(({ specifier, start, end, delimiter }) => {
      const id = importedAirlock(file, specifier, placement);
      if (id === undefined) return [];
      if (file.startsWith(`${placement.folder}/`) && !isRootReference(file, specifier, id)) {
        return [];
      }
      const module = id.slice('airlocks/'.length, -'.ts'.length);
      const style = importExtension(specifier, extension);
      const replacement = airlockSpecifier(placement, file, module, style);
      if (replacement === specifier) return [];
      return [{ start, end, replacement: encodedSpecifier(replacement, delimiter) }];
    })
    .toSorted((left, right) => right.start - left.start);
  let next = text;
  for (const edit of edits)
    next = `${next.slice(0, edit.start)}${edit.replacement}${next.slice(edit.end)}`;
  return next;
}

function textOfModule(
  id: GeneratedModuleId,
  project: ProjectInfo,
  placement: AirlockPlacement = ROOT_AIRLOCKS,
): string {
  return TEMPLATES[id].text({
    importStyle: project.importStyle,
    extension: project.extension,
    policiesImport: policiesImportOf(placement),
  });
}

function isModuleID(path: string): path is GeneratedModuleId {
  return path !== policiesTemplate.path && Object.hasOwn(TEMPLATES, path);
}

function addTemplateImports(wanted: Set<GeneratedModuleId>, project: ProjectInfo): boolean {
  let hasPolicies = false;
  for (const id of wanted) {
    for (const path of importedPaths(id, textOfModule(id, project))) {
      if (path === ROOT_AIRLOCKS.policiesFile) hasPolicies = true;
      if (isModuleID(path)) wanted.add(path);
    }
  }
  return hasPolicies;
}

async function strictPlacement(project: ProjectInfo, ports: Ports): Promise<AirlockPlacement> {
  return await operationValue(readAirlockPlacement(project.cwd, project.packageJSON, ports));
}

export async function generateModules(
  project: ProjectInfo,
  migratedFiles: readonly string[],
  ports: Ports,
): Promise<readonly GeneratedFile[]> {
  return generateAtPath(project, migratedFiles, ports, undefined);
}

export async function generateAtPath(
  project: ProjectInfo,
  migratedFiles: readonly string[],
  ports: Ports,
  policiesPath: string | undefined,
): Promise<readonly GeneratedFile[]> {
  const placement = await strictPlacement(project, ports);
  rejectPoliciesShift(placement, policiesPath);
  const wanted = new Set<GeneratedModuleId>();
  for (const file of migratedFiles) {
    const text = await ports.fs.readText(join(project.cwd, file));
    for (const path of importedPaths(file, text)) {
      if (isModuleID(path) && path !== httpResponseTemplate.path) wanted.add(path);
    }
    addWantedFromImports(wanted, file, text, placement);
  }
  if (addTemplateImports(wanted, project)) await ensurePolicies(project, placement, ports);
  const result = await writeTemplates(project, wanted, placement, ports, []);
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
  for (const { specifier } of importSites(file, text)) {
    const path = importedAirlock(file, specifier, placement);
    if (path !== undefined) wanted.add(path);
  }
}

class GenerationError extends NamedError('GenerationError')<{ readonly message: string }> {}

function rejectPoliciesShift(placement: AirlockPlacement, policiesPath: string | undefined): void {
  if (policiesPath !== undefined && placement.policiesFile !== policiesPath) {
    return panic(new GenerationError({ message: 'Airlock placement changed during generation' }));
  }
}

function unsafePart(part: string): boolean {
  return part === '..' || /[\\:]/u.test(part);
}

async function isVacant(
  fs: Ports['fs'],
  entryExists: Ports['fs']['entryExists'],
  path: string,
  cause: unknown,
): Promise<boolean> {
  if (!isMissingPath(cause) || entryExists === undefined) return false;
  return !(await entryExists.call(fs, path));
}

export const assertDestination = (cwd: string, file: string, ports: Ports): Op<void> =>
  op('assertDestination')(async (ctx): Promise<void> => {
    const { fs } = ports;
    const { realpath, entryExists } = fs;
    if (realpath === undefined) return;
    const root = await realpath.call(fs, cwd);
    let current = cwd;
    let expected = root;
    for (const part of file.split('/')) {
      if (unsafePart(part)) {
        return panic(new GenerationError({ message: `Unsafe generated path: ${file}` }));
      }
      current = join(current, part);
      expected = join(expected, part);
      const resolved = await ctx.use(
        settle(op('realPathOfPart')(async () => realpath.call(fs, current))),
      );
      if (resolved.kind === 'aborted') return panic(resolved.reason);
      if (resolved.kind === 'ok' && resolved.value === expected) continue;
      if (resolved.kind !== 'ok' && (await isVacant(fs, entryExists, current, causeOf(resolved)))) {
        return;
      }
      return panic(new GenerationError({ message: `Cannot verify generated path: ${current}` }));
    }
  });

type Creation = 'present' | 'written' | 'collision';

export const createGenerated = (
  cwd: string,
  file: string,
  text: string,
  ports: Ports,
): Op<Creation> =>
  op('createGenerated')(async (ctx): Promise<Creation> => {
    const path = join(cwd, file);
    const { fs } = ports;
    const present = await fs.exists(path);
    await ctx.use(assertDestination(cwd, file, ports));
    if (present) return 'present';
    const { createText } = fs;
    if (createText === undefined) {
      if (await fs.exists(path)) return 'collision';
      await fs.writeText(path, text);
      return 'written';
    }
    const refusal = await ctx.use(refusalOfCreate({ fs, createText, path, text }));
    if (refusal === undefined) return 'written';
    const { cause } = refusal;
    if (errorCode(cause) !== 'EEXIST' || !(await fs.exists(path))) return panic(cause);
    await ctx.use(assertDestination(cwd, file, ports));
    return 'collision';
  });

export const generatePolicies = (
  project: ProjectInfo,
  path: string,
  ports: Ports,
): Op<GeneratedFile> =>
  op('generatePolicies')(async (ctx): Promise<GeneratedFile> => {
    const text = policiesTemplate.text(project);
    const created = await ctx.use(createGenerated(project.cwd, path, text, ports));
    const status = created === 'collision' ? 'present' : created;
    return { module: policiesTemplate.path, path, status };
  });

async function ensurePolicies(
  project: ProjectInfo,
  placement: AirlockPlacement,
  ports: Ports,
): Promise<void> {
  const current = await strictPlacement(project, ports);
  if (current.policiesFile !== placement.policiesFile) {
    return panic(new GenerationError({ message: 'Airlock placement changed during generation' }));
  }
  await operationValue(generatePolicies(project, placement.policiesFile, ports));
}

async function writeTemplate(
  project: ProjectInfo,
  id: GeneratedModuleId,
  placement: AirlockPlacement,
  ports: Ports,
): Promise<GeneratedFile> {
  const targetPath = generatedPath(placement, id);
  const rendered = textOfModule(id, project, placement);
  const text = replaceImports(targetPath, rendered, placement, project.extension);
  const content = hasVersionLine(id) ? withVersionLine(id, text) : text;
  const created = await operationValue(createGenerated(project.cwd, targetPath, content, ports));
  const status = created === 'collision' ? 'present' : created;
  return { module: id, path: targetPath, status };
}

export async function writeTemplates(
  project: ProjectInfo,
  requested: ReadonlySet<GeneratedModuleId>,
  placement: AirlockPlacement,
  ports: Ports,
  into: GeneratedFile[],
): Promise<readonly GeneratedFile[]> {
  const wanted = new Set(requested);
  addTemplateImports(wanted, project);
  for (const id of templateIDs()) {
    if (wanted.has(id)) into.push(await writeTemplate(project, id, placement, ports));
  }
  return into;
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
    if (after === before) continue;
    await operationValue(assertDestination(project.cwd, file, ports));
    if ((await ports.fs.readText(path)) !== before) {
      return panic(new GenerationError({ message: `Source changed during generation: ${file}` }));
    }
    await ports.fs.writeText(path, after);
  }
}

export async function operationValue<Value>(operation: Op<Value>): Promise<Value> {
  const result = await run(operation);
  if (result.kind !== 'ok') return panic(causeOf(result));
  return result.value;
}
