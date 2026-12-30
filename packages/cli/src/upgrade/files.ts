import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import ts from 'typescript';
import { attempt } from '../airlocks/attempt.ts';
import type { DepSource, UsedImport } from '../deps-types.ts';
import type { Ports } from '../ports.ts';
import type { ProjectInfo } from '../types.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const readOr = (ports: Ports, path: string, fallback: string): Op<string> =>
  op('readOr')(async (): Promise<string> => {
    const read = await attempt(async () => ports.fs.readText(path));
    return read.kind === 'ok' ? read.value : fallback;
  });

const TEST_FILE = Object.freeze(
  /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:(?:^|\/)(?:test|tests|__tests__|__mocks__)\/)|(?:(?:^|\/)(?:vitest|jest|rstest)\.(?:setup|config)(?:\.[\w-]+)*\.[cm]?[jt]s$)|(?:(?:^|\/)test-setup\.[cm]?[jt]s$)/,
);
const TRACKED_SPECIFIER = Object.freeze(/^(?:@better-effect\/|zod(?:\/|$))/);

function specifiersOf(text: string, file: string): readonly string[] {
  const scanned = ts.preProcessFile(text, true, true).importedFiles.map((found) => found.fileName);
  const { statements } = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const reExported = statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier === undefined) return [];
    return ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : [];
  });
  return [...scanned, ...reExported];
}

export const usedImports = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<readonly UsedImport[]> =>
  op('usedImports')(async (ctx): Promise<readonly UsedImport[]> => {
    const production = new Map<string, boolean>();
    for (const file of files) {
      const text = await ctx.use(readOr(ports, join(cwd, file), ''));
      for (const specifier of specifiersOf(text, file)) {
        if (!TRACKED_SPECIFIER.test(specifier)) continue;
        production.set(specifier, (production.get(specifier) ?? false) || !TEST_FILE.test(file));
      }
    }
    return [...production].map(([specifier, isProduction]) => ({
      specifier,
      production: isProduction,
    }));
  });

const DECLARING_FIELDS = Object.freeze(['dependencies', 'devDependencies'] as const);

export const undeclaredImports = (
  project: ProjectInfo,
  files: readonly string[],
  known: readonly UsedImport[],
  ports: Ports,
): Op<readonly UsedImport[]> =>
  op('undeclaredImports')(async (ctx): Promise<readonly UsedImport[]> => {
    const declared = DECLARING_FIELDS.flatMap((field) => {
      const held = project.packageJSON[field];
      return isRecord(held) ? Object.keys(held) : [];
    });
    const names = new Set(known.map((used) => used.specifier));
    const found = await ctx.use(usedImports(project.cwd, files, ports));
    return found.filter(
      ({ specifier }) =>
        !names.has(specifier) &&
        !declared.some((name) => specifier === name || specifier.startsWith(`${name}/`)),
    );
  });

export const textsOf = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<ReadonlyMap<string, string>> =>
  op('textsOf')(async (ctx): Promise<ReadonlyMap<string, string>> => {
    const texts = new Map<string, string>();
    for (const file of files) texts.set(file, await ctx.use(readOr(ports, join(cwd, file), '')));
    return texts;
  });

export const hashes = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<ReadonlyMap<string, string>> =>
  op('hashes')(async (ctx): Promise<ReadonlyMap<string, string>> => {
    const found = new Map<string, string>();
    for (const file of files) {
      found.set(file, sha256(await ctx.use(readOr(ports, join(cwd, file), ''))));
    }
    return found;
  });

export const depSource = (options: UpgradeOptions, ports: Ports): Op<DepSource> =>
  op('depSource')(async (): Promise<DepSource> => {
    if (options.depsFrom === undefined) return { kind: 'registry' };
    const dir = resolve(options.cwd, options.depsFrom);
    const listed = await attempt(async () => ports.fs.list(dir));
    const names = listed.kind === 'ok' ? listed.value : [];
    return { kind: 'tarballs', dir, files: names.filter((name) => name.endsWith('.tgz')) };
  });
