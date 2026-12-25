import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { err, NamedError, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import ts from 'typescript';

export class PackageExportsError extends NamedError('PackageExportsError')<{
  readonly message: string;
}> {}

export type ExportKind =
  | 'class'
  | 'function'
  | 'const'
  | 'namespace'
  | 'enum'
  | 'interface'
  | 'type'
  | 'other';

export interface ExportInfo {
  readonly name: string;
  readonly kinds: readonly ExportKind[];
  readonly file: string;
  readonly line: number;
}

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  customConditions: ['@better-effect/source'],
  allowImportingTsExtensions: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};

const KIND_FLAGS: readonly (readonly [ExportKind, ts.SymbolFlags])[] = [
  ['class', ts.SymbolFlags.Class],
  ['function', ts.SymbolFlags.Function],
  ['const', ts.SymbolFlags.Variable],
  ['namespace', ts.SymbolFlags.Module],
  ['enum', ts.SymbolFlags.Enum],
  ['interface', ts.SymbolFlags.Interface],
  ['type', ts.SymbolFlags.TypeAlias],
];

function infoOf(checker: ts.TypeChecker, root: string, symbol: ts.Symbol): ExportInfo {
  const aliased = (symbol.flags & ts.SymbolFlags.Alias) !== 0;
  const resolved = aliased ? checker.getAliasedSymbol(symbol) : symbol;
  const kinds = KIND_FLAGS.filter(([, flag]) => (resolved.flags & flag) !== 0).map(
    ([kind]) => kind,
  );
  const node = resolved.declarations?.[0] ?? symbol.declarations?.[0];
  const where = node?.getSourceFile();
  return {
    name: symbol.name,
    kinds: kinds.length > 0 ? kinds : ['other'],
    file: where === undefined ? '' : path.relative(root, where.fileName),
    line:
      node === undefined || where === undefined
        ? 0
        : where.getLineAndCharacterOfPosition(node.getStart()).line + 1,
  };
}

export function listExports(
  files: readonly string[],
  root: string,
): Result<ReadonlyMap<string, readonly ExportInfo[]>, PackageExportsError> {
  const program = ts.createProgram([...files], COMPILER_OPTIONS);
  const checker = program.getTypeChecker();
  const result = new Map<string, readonly ExportInfo[]>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (source === undefined) {
      return err(new PackageExportsError({ message: `cannot read ${path.relative(root, file)}` }));
    }
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const exported = moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol);
    result.set(
      file,
      exported.map((symbol) => infoOf(checker, root, symbol)),
    );
  }
  return ok(result);
}

export function resolveMainEntry(
  packageDir: string,
  subpath: string,
): { readonly file?: string; readonly absent?: string } {
  const manifest: unknown = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  const exportsField = isRecord(manifest) ? manifest['exports'] : undefined;
  const target = isRecord(exportsField) ? exportsField[subpath] : undefined;
  const file = isRecord(target)
    ? [target['@better-effect/source'], target['types'], target['default']].find(
        (value) => typeof value === 'string',
      )
    : target;
  if (typeof file !== 'string') {
    return { absent: `package.json "exports" has no "${subpath}" entry` };
  }
  return { file: path.resolve(packageDir, file) };
}

export function readPackages(root: string): ReadonlyMap<string, string> {
  const dir = path.join(root, 'packages');
  const result = new Map<string, string>();
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const manifest = path.join(dir, name, 'package.json');
    if (existsSync(manifest)) {
      const data: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
      if (isRecord(data) && typeof data['name'] === 'string') {
        result.set(data['name'], path.join(dir, name));
      }
    }
  }
  return result;
}
