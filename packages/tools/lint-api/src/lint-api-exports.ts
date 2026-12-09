import ts from 'typescript';
import { entryExports } from './lint-api-symbols.ts';
import type { EntryExport } from './lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, PublicApi } from './lint-api-model.ts';

const DEPENDENCY_FOLDER = '/node_modules/';

export interface Exported extends EntryExport, Pick<ApiFinding, 'packageName' | 'subpath'> {}

export function exportedOf(api: PublicApi, entry: ApiEntry): readonly Exported[] {
  const { packageName, subpath } = entry;
  return entryExports(api.program, entry).map((exported) => ({
    packageName,
    subpath,
    ...exported,
  }));
}

export function ownerTypes(
  checker: ts.TypeChecker,
  { target, value }: EntryExport,
): readonly ts.Type[] {
  const { Class, Interface, TypeAlias, Variable } = ts.SymbolFlags;
  const is = (flags: ts.SymbolFlags): boolean => (target.flags & flags) !== 0;
  return [
    ...(is(Class | Interface | TypeAlias) ? [checker.getDeclaredTypeOfSymbol(target)] : []),
    ...(value && is(Class | Variable)
      ? [checker.getNonNullableType(checker.getTypeOfSymbol(target))]
      : []),
  ];
}

export function isOurs(program: ts.Program, node: ts.Node): boolean {
  const source = node.getSourceFile();
  return (
    !program.isSourceFileDefaultLibrary(source) && !source.fileName.includes(DEPENDENCY_FOLDER)
  );
}
