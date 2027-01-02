import type { Context, Node } from '@oxlint/plugins';
import { asNode, nameOrValueOf, nodesOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { importDeclarations } from './imports.ts';

export const CLASSIC_ZOD_SPECIFIERS: readonly string[] = Object.freeze(['zod', 'zod/v4', 'zod/v3']);
export const MINI_ZOD_SPECIFIERS: readonly string[] = Object.freeze([
  'zod/mini',
  'zod/v4/mini',
  'zod/v4-mini',
]);

export interface ZodImport {
  readonly source: string;
  readonly declaration: NodeRecord;
}

const MODULE_ROOTS: ReadonlySet<string> = Object.freeze(new Set(['z', '*', 'default']));

function isTypeOnly(node: NodeRecord): boolean {
  return node['importKind'] === 'type';
}

function isValueDeclaration(declaration: NodeRecord): boolean {
  if (isTypeOnly(declaration)) return false;
  const specifiers = nodesOf(declaration['specifiers']);
  return specifiers.length === 0 || specifiers.some((specifier) => !isTypeOnly(specifier));
}

export function valueImportsFrom(
  program: Node,
  specifiers: readonly string[],
): readonly ZodImport[] {
  return importDeclarations(program).flatMap((declaration) => {
    const source = stringTextOf(declaration['source']);
    if (source === undefined || !specifiers.includes(source)) return [];
    return isValueDeclaration(declaration) ? [{ source, declaration }] : [];
  });
}

export function reportClassicImports(context: Context, program: Node, messageId: string): void {
  for (const { source, declaration } of valueImportsFrom(program, CLASSIC_ZOD_SPECIFIERS)) {
    context.report({ node: asNode(declaration), messageId, data: { source } });
  }
}

function importedNameOf(specifier: NodeRecord): string | undefined {
  if (specifier['type'] === 'ImportDefaultSpecifier') return 'default';
  if (specifier['type'] === 'ImportNamespaceSpecifier') return '*';
  return specifier['type'] === 'ImportSpecifier' ? nameOrValueOf(specifier['imported']) : undefined;
}

export function miniValueBindings(program: Node): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const { declaration } of valueImportsFrom(program, MINI_ZOD_SPECIFIERS)) {
    for (const specifier of nodesOf(declaration['specifiers'])) {
      if (isTypeOnly(specifier)) continue;
      const local = nameOrValueOf(specifier['local']);
      const imported = importedNameOf(specifier);
      if (local !== undefined && imported !== undefined) found.set(local, imported);
    }
  }
  return found;
}

export function isModuleRoot(imported: string): boolean {
  return MODULE_ROOTS.has(imported);
}
