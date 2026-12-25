import type { Context, Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, nameOrValueOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { failureBaseOf } from '../../kit/const-base.ts';
import type { BetterEffectImports } from '../../kit/const-base.ts';
import { importDeclarations } from '../../kit/imports.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface TagUse {
  readonly node: NodeRecord;
  readonly tag: string | undefined;
  readonly reportAt: NodeRecord | undefined;
}

export function tagUses(
  context: Context,
  program: Node,
  imports: BetterEffectImports,
): readonly TagUse[] {
  const found: TagUse[] = [];
  function visit(node: NodeRecord): void {
    if (node['type'] === 'ClassDeclaration' || node['type'] === 'ClassExpression') {
      const base = failureBaseOf(context, node, imports);
      if (base !== undefined) {
        const first: unknown = listOf(base.call['arguments'])[0];
        found.push({
          node,
          tag: stringTextOf(first),
          reportAt: base.heldAt ?? (isRecord(first) ? first : undefined),
        });
      }
    }
    for (const child of childNodes(node)) visit(child);
  }
  visit(asRecord(program));
  return found;
}

const NAMED_ERROR: BeName = Object.freeze({ pkg: 'core', name: 'NamedError' });

function isValueImport(node: NodeRecord): boolean {
  return node['importKind'] !== 'type';
}

function namedErrorLocals(declaration: NodeRecord): readonly string[] {
  return listOf(declaration['specifiers']).flatMap((specifier) => {
    if (!isRecord(specifier) || specifier['type'] !== 'ImportSpecifier') return [];
    if (!isValueImport(specifier) || nameOrValueOf(specifier['imported']) !== NAMED_ERROR.name) {
      return [];
    }
    const local = nameOrValueOf(specifier['local']);
    return local === undefined ? [] : [local];
  });
}

export function namedErrorImports(
  program: Node,
  isListed: (source: string) => boolean,
): ReadonlyMap<string, BeName> {
  const found = new Map<string, BeName>();
  for (const declaration of importDeclarations(program)) {
    const source = stringTextOf(declaration['source']);
    if (source === undefined || !isValueImport(declaration) || !isListed(source)) continue;
    for (const local of namedErrorLocals(declaration)) found.set(local, NAMED_ERROR);
  }
  return found;
}
