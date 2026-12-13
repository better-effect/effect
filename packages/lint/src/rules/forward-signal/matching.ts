import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface SignalFunction {
  readonly name: string;

  readonly module?: string;

  readonly member?: boolean;
  readonly option?: 'signal' | 'abortSignal';
  readonly argIndex?: number;
}

export interface SignalTarget {
  readonly name: string;
  readonly option: 'signal' | 'abortSignal';

  readonly argIndex: number | undefined;
}

export interface ImportBinding {
  readonly source: string;
  readonly imported: string;
}

function bare(source: string): string {
  return source.startsWith('node:') ? source.slice('node:'.length) : source;
}

function specifierBinding(
  source: string,
  specifier: unknown,
): readonly [string, ImportBinding] | undefined {
  if (!isRecord(specifier)) return undefined;
  const local = specifier['local'];
  if (!isRecord(local) || typeof local['name'] !== 'string') return undefined;
  const imported = specifier['imported'];
  const importedName =
    specifier['type'] === 'ImportSpecifier' && isRecord(imported)
      ? String(imported['name'] ?? imported['value'])
      : '*';
  return [local['name'], { source, imported: importedName }];
}

export function importBindings(body: readonly unknown[]): ReadonlyMap<string, ImportBinding> {
  const bindings = new Map<string, ImportBinding>();
  for (const statement of body) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || typeof source['value'] !== 'string') continue;
    const specifiers = Array.isArray(statement['specifiers'])
      ? listOf(statement['specifiers'])
      : [];
    for (const specifier of specifiers) {
      const entry = specifierBinding(source['value'], specifier);
      if (entry !== undefined) bindings.set(entry[0], entry[1]);
    }
  }
  return bindings;
}

function targetOf(entry: SignalFunction): SignalTarget {
  return { name: entry.name, option: entry.option ?? 'signal', argIndex: entry.argIndex };
}

function identifierMatches(
  entry: SignalFunction,
  local: string,
  binding: ImportBinding | undefined,
): boolean {
  if (entry.module === undefined) return entry.name === local;
  if (binding?.imported !== entry.name) return false;
  return bare(binding.source) === bare(entry.module);
}

function memberMatches(entry: SignalFunction, binding: ImportBinding | undefined): boolean {
  if (entry.module === undefined) return entry.member === true;
  if (binding?.imported !== '*') return false;
  return bare(binding.source) === bare(entry.module);
}

export function matchListed(
  callee: NodeRecord,
  entries: readonly SignalFunction[],
  imports: ReadonlyMap<string, ImportBinding>,
): SignalTarget | undefined {
  if (callee['type'] === 'Identifier') {
    const local = String(callee['name']);
    const binding = imports.get(local);
    const found = entries.find((entry) => identifierMatches(entry, local, binding));
    return found === undefined ? undefined : targetOf(found);
  }
  const object = callee['object'];
  const property = callee['property'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (!isRecord(property) || typeof property['name'] !== 'string') return undefined;
  const propertyName = property['name'];
  const binding =
    isRecord(object) && object['type'] === 'Identifier'
      ? imports.get(String(object['name']))
      : undefined;
  const found = entries.find(
    (entry) => entry.name === propertyName && memberMatches(entry, binding),
  );
  return found === undefined ? undefined : targetOf(found);
}
