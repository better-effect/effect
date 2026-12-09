import { existsSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { airlock, run, unreachable } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ScriptIoError } from '../script-io-error.ts';

export interface ExportedNames {
  readonly values: readonly string[];
  readonly types: readonly string[];
}

const messageOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

const reader: Airlock<ScriptIoError> = airlock({
  classify: (thrown) => new ScriptIoError({ message: messageOf(thrown) }),
  retryOnError: false,
});

const FALLBACK_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};

function optionsFor(root: string): ts.CompilerOptions {
  const base = path.join(root, 'tsconfig.base.json');
  if (!existsSync(base)) return FALLBACK_OPTIONS;
  const read = ts.readConfigFile(base, (file) => ts.sys.readFile(file));
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, root);
  return {
    ...parsed.options,
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
    isolatedDeclarations: false,
    types: [],
  };
}

function isValueSymbol(checker: ts.TypeChecker, exported: ts.Symbol): boolean {
  const typeOnly = (exported.declarations ?? []).some((node) =>
    ts.isTypeOnlyImportOrExportDeclaration(node),
  );
  if (typeOnly) return false;
  const target =
    (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported);
  return (target.flags & ts.SymbolFlags.Value) !== 0;
}

function exportedNames(root: string, name: string): ExportedNames {
  const entry = path.join(root, 'packages', name, 'src', 'index.ts');
  if (!existsSync(entry)) unreachable(`packages/${name}/src/index.ts is missing`);
  const program = ts.createProgram({ rootNames: [entry], options: optionsFor(root) });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  if (source === undefined) unreachable(`packages/${name}/src/index.ts did not load`);
  const moduleSymbol = checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) {
    unreachable(`packages/${name}/src/index.ts has no module symbol`);
  }
  const values: string[] = [];
  const types: string[] = [];
  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    if (isValueSymbol(checker, exported)) values.push(exported.name);
    else types.push(exported.name);
  }
  return { values: values.toSorted(), types: types.toSorted() };
}

export async function readExportedNames(
  root: string,
  name: string,
): Promise<Result<ExportedNames, ScriptIoError>> {
  return await run(reader(() => exportedNames(root, name)));
}
