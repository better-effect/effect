import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { beCallee } from '../../kit/better-effect-imports.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { propertyKeyName } from '../../kit/options.ts';

/** A wrapped secret found in a schema expression. */
export interface FoundSecret {
  /** Keys from the schema root to the secret. */
  readonly path: readonly string[];
  /** The object property that holds the secret (the report node). */
  readonly property: NodeRecord;
}

/** Names the walk needs. */
export interface DiscoverContext {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
  /** Same-file `const` initialisers by name. */
  readonly constants: ReadonlyMap<string, NodeRecord>;
}

function isConfigExport(
  callee: unknown,
  context: DiscoverContext,
  wanted: readonly string[],
): boolean {
  const found = beCallee(callee, context.names, context.namespaces);
  return found?.pkg === 'config' && wanted.includes(found.name);
}

/** The expression a function argument returns (expression body, or a trailing `return`). */
function returnedExpression(fn: NodeRecord): NodeRecord | undefined {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return body;
  const statements = body['body'];
  const last: unknown = Array.isArray(statements)
    ? (statements as readonly unknown[]).at(-1)
    : undefined;
  if (!isRecord(last) || last['type'] !== 'ReturnStatement') return undefined;
  const argument = last['argument'];
  return isRecord(argument) ? argument : undefined;
}

/** Secrets found in `node`, appended to `found` (one per distinct path, first one wins). */
export function discoverSecrets(
  node: unknown,
  path: readonly string[],
  holder: NodeRecord | undefined,
  context: DiscoverContext,
  found: FoundSecret[],
): void {
  if (!isRecord(node)) return;
  if (node['type'] === 'ObjectExpression') {
    const properties = node['properties'];
    if (!Array.isArray(properties)) return;
    for (const property of properties as readonly unknown[]) {
      if (!isRecord(property) || property['type'] !== 'Property') continue;
      if (property['computed'] === true || property['method'] === true) continue;
      if (property['kind'] !== undefined && property['kind'] !== 'init') continue;
      const key = propertyKeyName(property);
      if (key !== undefined)
        discoverSecrets(property['value'], [...path, key], property, context, found);
    }
    return;
  }
  if (node['type'] !== 'CallExpression') return;
  if (isConfigExport(node['callee'], context, ['secret', 'redacted'])) {
    const dotted = JSON.stringify(path);
    if (holder !== undefined && !found.some((entry) => JSON.stringify(entry.path) === dotted)) {
      found.push({ path, property: holder });
    }
    return;
  }
  const args = node['arguments'];
  if (!Array.isArray(args)) return;
  for (const argument of args as readonly unknown[]) {
    if (!isRecord(argument)) continue;
    const type = argument['type'];
    if (type === 'ArrowFunctionExpression' || type === 'FunctionExpression') {
      discoverSecrets(returnedExpression(argument), path, holder, context, found);
    } else discoverSecrets(argument, path, holder, context, found);
  }
}
