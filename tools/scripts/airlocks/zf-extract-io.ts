import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { airlockSync, ok } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { extractFailureOf } from '../zf-extract-error.ts';
import type { ExtractError } from '../zf-extract-error.ts';

export const LEGACY_SRC = 'ze-factory/legacy/agent-director/src';
export const LEGACY_TEST = 'ze-factory/legacy/test';
export const OWNER_TABLE = 'ze-factory/legacy/test/support/agent-director/layer-owners.ts';
export const FACTORY_ROOT = 'ze-factory';

export interface ModuleExports {
  readonly values: readonly string[];
  readonly types: readonly string[];
}

export type Done<T> = SyncResult<T, ExtractError>;

const SKIPPED = new Set(['node_modules', 'out-tsc']);

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowImportingTsExtensions: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  customConditions: ['@better-effect/source'],
};

function attempt<T>(action: () => T): Done<T> {
  return airlockSync(action, extractFailureOf);
}

export function parseSource(text: string): Done<ts.SourceFile> {
  return attempt(() =>
    ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
  );
}

export function readText(root: string, relative: string): Done<string | undefined> {
  return attempt(() => {
    const file = path.join(root, relative);
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  });
}

export function writeText(root: string, relative: string, text: string): Done<undefined> {
  return attempt(() => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return undefined;
  });
}

export function git(root: string, args: readonly string[]): Done<string> {
  return attempt(() =>
    execFileSync('git', [...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

export function gitMove(root: string, from: string, to: string): Done<string> {
  const made = attempt(() => mkdirSync(path.dirname(path.join(root, to)), { recursive: true }));
  return made.kind === 'ok' ? git(root, ['mv', from, to]) : made;
}

export function dirtyPaths(root: string, paths: readonly string[]): Done<readonly string[]> {
  const status = git(root, ['status', '--porcelain', '--', ...paths]);
  if (status.kind !== 'ok') return status;
  return ok(
    status.value
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => line.slice(3)),
  );
}

export function formatFiles(root: string, files: readonly string[]): Done<string> {
  if (files.length === 0) return ok('');
  return attempt(() =>
    execFileSync('pnpm', ['exec', 'oxfmt', ...files], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

export function filesUnder(root: string, relative: string): Done<ReadonlyMap<string, string>> {
  return attempt(() => {
    const files = new Map<string, string>();
    const walk = (folder: string): void => {
      const absolute = path.join(root, relative, folder);
      if (!existsSync(absolute)) return;
      for (const entry of readdirSync(absolute, { withFileTypes: true })) {
        const next = path.posix.join(folder, entry.name);
        if (entry.isDirectory() && !SKIPPED.has(entry.name)) walk(next);
        if (entry.isFile() && entry.name.endsWith('.ts')) {
          files.set(next, readFileSync(path.join(absolute, entry.name), 'utf8'));
        }
      }
    };
    walk('');
    return files;
  });
}

export function exportsOf(
  root: string,
  modules: readonly string[],
): Done<ReadonlyMap<string, ModuleExports>> {
  return attempt(() => {
    const files = modules.map((module) => path.join(root, LEGACY_SRC, `${module}.ts`));
    const program = ts.createProgram(files, COMPILER_OPTIONS);
    const checker = program.getTypeChecker();
    const result = new Map<string, ModuleExports>();
    for (const module of modules) {
      const source = program.getSourceFile(path.join(root, LEGACY_SRC, `${module}.ts`));
      const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const values: string[] = [];
      const types: string[] = [];
      for (const exported of symbol === undefined ? [] : checker.getExportsOfModule(symbol)) {
        const target =
          (exported.flags & ts.SymbolFlags.Alias) === 0
            ? exported
            : checker.getAliasedSymbol(exported);
        const isValue = (target.flags & ts.SymbolFlags.Value) !== 0;
        (isValue ? values : types).push(exported.name);
      }
      result.set(module, { values, types });
    }
    return result;
  });
}
