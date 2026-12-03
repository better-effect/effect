/** What the API map reads from the packages of the workspace, with the TypeScript compiler. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isRecord } from './api-map-model.ts';
import type { ExportInfo, ExportKind } from './api-map-model.ts';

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

/** Exports of each file from the TypeScript program: re-exports and `export type` are resolved, nothing is grepped. */
export function listExports(
  files: readonly string[],
  root: string,
): ReadonlyMap<string, readonly ExportInfo[]> {
  const program = ts.createProgram([...files], COMPILER_OPTIONS);
  const checker = program.getTypeChecker();
  const result = new Map<string, readonly ExportInfo[]>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (source === undefined) {
      throw new Error(`cannot read ${path.relative(root, file)}`);
    }
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const exported = moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol);
    result.set(
      file,
      exported.map((symbol): ExportInfo => {
        const resolved =
          symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const kinds = KIND_FLAGS.filter(([, flag]) => resolved.flags & flag).map(([kind]) => kind);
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
      }),
    );
  }
  return result;
}

/** The source file of a package entry from package.json "exports", or why there is none. */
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

/** Folder of every package below `packages/` that has a name, by that name. */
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
