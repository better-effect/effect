import type { Context, Node } from '@oxlint/plugins';
import { entityPath } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { scopeAt } from '../../kit/node-guards.ts';
import { GLOBAL_HOLDERS } from '../../kit/platform-globals.ts';
import { declaredVariable } from './suggest.ts';

export type CryptoSource = 'crypto.randomUUID' | 'crypto.getRandomValues';

const CRYPTO_MODULES: ReadonlySet<string> = new Set(['node:crypto', 'crypto']);
const CRYPTO_OBJECTS: ReadonlySet<string> = new Set(['*', 'default', 'webcrypto']);

function sourceOf(functionName: string | undefined): CryptoSource | undefined {
  if (functionName === 'randomUUID') return 'crypto.randomUUID';
  return functionName === 'getRandomValues' ? 'crypto.getRandomValues' : undefined;
}

function globalFunction(path: readonly string[]): string | undefined {
  const isHeld = GLOBAL_HOLDERS.has(path[0] ?? '');
  const [object, functionName, ...rest] = isHeld ? path.slice(1) : path;
  return object === 'crypto' && rest.length === 0 ? functionName : undefined;
}

function importedFunction(
  entry: ImportedName | undefined,
  members: readonly string[],
): string | undefined {
  if (entry === undefined || !CRYPTO_MODULES.has(entry.source)) return undefined;
  const [member, ...rest] = members;
  if (member === undefined) return entry.imported;
  return CRYPTO_OBJECTS.has(entry.imported) && rest.length === 0 ? member : undefined;
}

export function makeCryptoClassifier(
  context: Context,
  program: Node,
): (call: NodeRecord) => CryptoSource | undefined {
  const imports = importedNames(program);
  return (call) => {
    const path = entityPath(call['callee'])?.split('.') ?? [];
    const [root, ...members] = path;
    if (root === undefined) return undefined;
    const variable = declaredVariable(scopeAt(context.sourceCode, call), root);
    if (variable === undefined) return sourceOf(globalFunction(path));
    const isImport = variable.defs[0]?.type === 'ImportBinding';
    return isImport ? sourceOf(importedFunction(imports.get(root), members)) : undefined;
  };
}
