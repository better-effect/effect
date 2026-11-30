import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** One signal-taking function the rule knows about. */
export interface SignalFunction {
  readonly name: string;
  /** Module the function is imported from; without it the name alone identifies a call of a plain identifier. */
  readonly module?: string;
  /** Also match a method call `object.<name>(...)` (SDK clients); needs no module. */
  readonly member?: boolean;
  readonly option?: 'signal' | 'abortSignal';
  readonly argIndex?: number;
}

/** A call matched to the place its options argument and key are found at. */
export interface SignalTarget {
  /** Name shown in the report. */
  readonly name: string;
  readonly option: 'signal' | 'abortSignal';
  /** Index of the options argument; undefined means the request style (object first, or URL then options). */
  readonly argIndex: number | undefined;
}

/** What an import binds: the imported name, or `*` for a default or namespace import. */
export interface ImportBinding {
  readonly source: string;
  readonly imported: string;
}

/** Module specifier without the `node:` prefix, so `http` and `node:http` compare equal. */
function bare(source: string): string {
  return source.startsWith('node:') ? source.slice('node:'.length) : source;
}

/** Local name to binding for every import of the file. */
export function importBindings(body: readonly unknown[]): ReadonlyMap<string, ImportBinding> {
  const bindings = new Map<string, ImportBinding>();
  for (const statement of body) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || typeof source['value'] !== 'string') continue;
    const specifiers = Array.isArray(statement['specifiers'])
      ? (statement['specifiers'] as readonly unknown[])
      : [];
    for (const specifier of specifiers) {
      if (!isRecord(specifier)) continue;
      const local = specifier['local'];
      if (!isRecord(local) || typeof local['name'] !== 'string') continue;
      const imported = specifier['imported'];
      const importedName =
        specifier['type'] === 'ImportSpecifier' && isRecord(imported)
          ? String(imported['name'] ?? imported['value'])
          : '*';
      bindings.set(local['name'], { source: source['value'], imported: importedName });
    }
  }
  return bindings;
}

function targetOf(entry: SignalFunction): SignalTarget {
  return { name: entry.name, option: entry.option ?? 'signal', argIndex: entry.argIndex };
}

/** The listed function a call refers to, or undefined. */
export function matchListed(
  callee: NodeRecord,
  entries: readonly SignalFunction[],
  imports: ReadonlyMap<string, ImportBinding>,
): SignalTarget | undefined {
  if (callee['type'] === 'Identifier') {
    const local = String(callee['name']);
    const binding = imports.get(local);
    for (const entry of entries) {
      if (entry.module === undefined) {
        if (entry.name === local) return targetOf(entry);
      } else if (
        binding !== undefined &&
        binding.imported === entry.name &&
        bare(binding.source) === bare(entry.module)
      ) {
        return targetOf(entry);
      }
    }
    return undefined;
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
  for (const entry of entries) {
    if (entry.name !== propertyName) continue;
    if (entry.module === undefined) {
      if (entry.member === true) return targetOf(entry);
    } else if (
      binding !== undefined &&
      binding.imported === '*' &&
      bare(binding.source) === bare(entry.module)
    ) {
      return targetOf(entry);
    }
  }
  return undefined;
}
