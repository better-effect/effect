import { isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

export const RESULT_TYPE_NAMES: ReadonlySet<string> = new Set([
  'Result',
  'SyncResult',
  'Op',
  'Airlock',
]);

export type TypeAliases = ReadonlyMap<string, unknown>;

export function typeAliasesOf(body: readonly NodeRecord[]): TypeAliases {
  const aliases = new Map<string, unknown>();
  for (const statement of body) {
    const declaration = isRecord(statement['declaration']) ? statement['declaration'] : statement;
    const id = declaration['id'];
    if (declaration['type'] === 'TSTypeAliasDeclaration' && isRecord(id)) {
      aliases.set(String(id['name']), declaration['typeAnnotation']);
    }
  }
  return aliases;
}

function typeNameOf(reference: NodeRecord): string | undefined {
  const name = reference['typeName'];
  if (!isRecord(name)) return undefined;
  if (name['type'] === 'TSQualifiedName' && isRecord(name['right'])) {
    return String(name['right']['name']);
  }
  return typeof name['name'] === 'string' ? name['name'] : undefined;
}

function firstTypeArgument(reference: NodeRecord): unknown {
  const list = reference['typeArguments'] ?? reference['typeParameters'];
  return isRecord(list) ? nodesOf(list['params'])[0] : undefined;
}

function isResultType(type: unknown, aliases: TypeAliases, seen: ReadonlySet<string>): boolean {
  if (!isRecord(type) || type['type'] !== 'TSTypeReference') return false;
  const name = typeNameOf(type);
  if (name === undefined) return false;
  if (name === 'Promise') return isResultType(firstTypeArgument(type), aliases, seen);
  if (RESULT_TYPE_NAMES.has(name)) return true;
  if (seen.has(name)) return false;
  return isResultType(aliases.get(name), aliases, new Set([...seen, name]));
}

export function declaresResult(fn: NodeRecord, aliases: TypeAliases): boolean {
  const annotation = fn['returnType'];
  return (
    isRecord(annotation) && isResultType(annotation['typeAnnotation'], aliases, new Set<string>())
  );
}
