import type { Context, ESTree } from '@oxlint/plugins';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { namesOf } from './module-state-names.ts';
import { unwrap } from './module-state-syntax.ts';

export const DEFAULT_EXPORT_NAME = 'default';

function isListedFile(filename: string, file: string): boolean {
  return filename === file || filename.endsWith(`/${file}`);
}

export function publishedNames(context: Context): ReadonlySet<string> {
  const [option]: readonly unknown[] = context.options;
  const record = isRecord(option) ? option['publicExports'] : undefined;
  if (!isRecord(record)) return new Set();
  const filename = context.filename.replaceAll('\\', '/');
  const lists = Object.entries(record)
    .filter(([file]) => isListedFile(filename, file))
    .map(([, names]) => names);
  return new Set(lists.flatMap((names) => (isArray(names) ? names.filter(isString) : [])));
}

function defaultExportsOf(statement: ESTree.Node): readonly string[] {
  if (statement.type === 'ExportDefaultDeclaration') {
    const declaration = unwrap(statement.declaration);
    if (declaration.type === 'Identifier') return [declaration.name];
    return declaration.type === 'ClassDeclaration' ? namesOf(declaration.id) : [];
  }
  if (statement.type !== 'ExportNamedDeclaration') return [];
  return statement.specifiers.flatMap(({ local, exported }) =>
    exported.type === 'Identifier' && exported.name === DEFAULT_EXPORT_NAME ? namesOf(local) : [],
  );
}

export function publicationOf(
  program: ESTree.Program,
  context: Context,
): (names: readonly string[]) => boolean {
  const listed = publishedNames(context);
  const defaults = new Set(
    listed.has(DEFAULT_EXPORT_NAME) ? program.body.flatMap(defaultExportsOf) : [],
  );
  return (names) => names.some((name) => listed.has(name) || defaults.has(name));
}
