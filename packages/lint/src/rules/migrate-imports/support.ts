import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { aliasBase } from '../../kit/emitted-names.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import {
  fateOf,
  BARE_IMPORT_MODULES,
  GENERATED_NAMES,
  KNOWN_NAMES,
  MAPPING,
  SCHEMA_NAMES,
  RETIRED_NAMES,
} from '../../mapping.ts';
import type { GeneratedName, KnownName } from '../../mapping.ts';

/** Order in which added import declarations are emitted. */
export const PACKAGE_ORDER: readonly string[] = [
  '@better-effect/core',
  '@better-effect/schedule',
  '@better-effect/cache',
  '@better-effect/wire',
  '@better-effect/test',
  '@better-effect/schema',
];

/** Module of the zod namespace import that a fixer-written `z` gets (DL-104). */
export const ZOD_NAMESPACE = { local: 'z', source: 'zod/mini' } as const;

/** How added imports of better-effect names are spelled: one package per module, or the umbrella package's subpaths. */
export type ImportStyle = 'packages' | 'kit';

/** Style used when the rule gets no option. */
export const DEFAULT_IMPORT_STYLE: ImportStyle = 'packages';

const PACKAGE_PREFIX = '@better-effect/';
const KIT_SOURCE = '@better-effect/kit';

/** Import source of a package under a style: the package itself, or the umbrella package (subpath except for core). */
export function sourceFor(pkg: string, style: ImportStyle): string {
  if (style === 'packages' || pkg === '@better-effect/core') {
    return style === 'packages' ? pkg : KIT_SOURCE;
  }
  return `${KIT_SOURCE}/${pkg.slice(PACKAGE_PREFIX.length)}`;
}

export const GENERATED_BY_NAME: ReadonlyMap<string, GeneratedName> = new Map(
  GENERATED_NAMES.map((entry) => [entry.name, entry]),
);
export const RETIRED: ReadonlySet<string> = new Set(RETIRED_NAMES);

export const KNOWN_BY_NAME: ReadonlyMap<string, KnownName> = new Map(
  [...KNOWN_NAMES, ...SCHEMA_NAMES].map((entry) => [entry.name, entry]),
);
/** The value name an alias written by a fixer (`runOp`, `runOp2`) stands for; the alias is imported as `<name> as <alias>`. */
export function knownFromAlias(alias: string): KnownName | undefined {
  const base = aliasBase(alias);
  const known = base === undefined ? undefined : KNOWN_BY_NAME.get(base);
  return known === undefined || known.typeOnly ? undefined : known;
}

/** `KNOWN_NAMES` entry for a name or an alias of a value name. */
export function knownFor(name: string): KnownName | undefined {
  return KNOWN_BY_NAME.get(name) ?? knownFromAlias(name);
}

export const MODULES_WITH_ENTRIES: ReadonlySet<string> = new Set(
  MAPPING.map((entry) => entry.module).filter((module) => !BARE_IMPORT_MODULES.has(module)),
);

export type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

/** A text replacement; fixes of one pass must not overlap. */
export interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Finding {
  readonly node: Node;
  readonly position: number;
  readonly messageId: string;
  readonly data?: Record<string, string>;
  readonly edit?: Edit;
}

export interface ImportGroup {
  /** Package the names belong to, or the generated module specifier. */
  readonly pkg: string;
  readonly source: string;
  readonly generated: boolean;
  readonly kind: 'type' | 'value';
  readonly names: string[];
  /** Local name of a namespace import (`import * as z from 'zod/mini'`); the group then has no named specifiers. */
  readonly namespace?: string;
}

export function stringValue(node: unknown): string {
  return isRecord(node) && typeof node['value'] === 'string' ? node['value'] : '';
}

export function isEffectSource(source: string): boolean {
  return source === 'effect' || source.startsWith('effect/');
}

export function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(declaration['specifiers'])
    ? (declaration['specifiers'] as readonly NodeRecord[])
    : [];
}

export function importedName(specifier: NodeRecord): string {
  const imported = specifier['imported'];
  if (isRecord(imported)) {
    if (typeof imported['name'] === 'string') return imported['name'];
    if (typeof imported['value'] === 'string') return imported['value'];
  }
  const local = specifier['local'];
  return isRecord(local) && typeof local['name'] === 'string' ? local['name'] : '';
}

export function lineEnding(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** Start of the removal range: the declaration plus its trailing line break. */
export function withLineBreak(text: string, end: number): number {
  if (text.startsWith('\r\n', end)) return end + 2;
  return text.startsWith('\n', end) ? end + 1 : end;
}

/** Insert position for a file without imports: before the first statement and its attached comments, after a shebang. */
export function firstInsertPosition(text: string, firstStatementStart: number): number {
  let position = text.lastIndexOf('\n', firstStatementStart - 1) + 1;
  if (position < firstStatementStart && text.slice(position, firstStatementStart).trim() !== '') {
    position = firstStatementStart;
  }
  while (position > 0) {
    const previousStart = text.lastIndexOf('\n', position - 2) + 1;
    const line = text.slice(previousStart, position).trim();
    const isComment =
      line.startsWith('//') || line.startsWith('/*') || line.startsWith('*') || line.endsWith('*/');
    if (!isComment) break;
    position = previousStart;
  }
  return position;
}

export function groupText(group: ImportGroup): string {
  if (group.namespace !== undefined)
    return `import * as ${group.namespace} from '${group.source}';`;
  const names = [...group.names].sort();
  const keyword = group.kind === 'type' ? 'import type' : 'import';
  return `${keyword} { ${names.join(', ')} } from '${group.source}';`;
}

/** Resolves the `<module>.<member>` use that starts at `identifier`, climbing over member accesses. */
export function useAt(
  identifier: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): { readonly node: NodeRecord; readonly module: string; readonly member: string } | undefined {
  let current: NodeRecord = identifier;
  for (;;) {
    const resolved = resolveEffectMember(asNode(current), bindings);
    if (resolved !== undefined && resolved.module !== '*') return { node: current, ...resolved };
    const parent = parentOf(current);
    if (
      parent === undefined ||
      !(
        (parent['type'] === 'MemberExpression' && parent['object'] === current) ||
        (parent['type'] === 'TSQualifiedName' && parent['left'] === current)
      )
    ) {
      return undefined;
    }
    current = parent;
  }
}

/** An unbound name that is also an effect module (`Clock`) and is the object of a member access is the module, not the type. */
export function isNamespaceUse(identifier: NodeRecord, name: string): boolean {
  if (!MODULES_WITH_ENTRIES.has(name) || name in globalThis) return false;
  const parent = parentOf(identifier);
  return (
    parent !== undefined &&
    ((parent['type'] === 'MemberExpression' && parent['object'] === identifier) ||
      (parent['type'] === 'TSQualifiedName' && parent['left'] === identifier))
  );
}

export function moduleFate(module: string): string {
  const fate = fateOf(module);
  return fate === undefined ? 'unmapped' : `${fate.disposition}: ${fate.target}`;
}

export function reexportFindings(program: NodeRecord, into: Finding[]): void {
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (
      statement['type'] !== 'ExportNamedDeclaration' &&
      statement['type'] !== 'ExportAllDeclaration'
    ) {
      continue;
    }
    if (!isEffectSource(stringValue(statement['source']))) continue;
    into.push({
      node: asNode(statement),
      position: rangeOf(statement)[0],
      messageId: 'fallbackReExport',
    });
  }
}

/** An unbound `z` that is the object of a member access (`z.object`, or `z.infer` in a type) stands for the zod namespace. */
export function isZodNamespaceUse(identifier: NodeRecord, name: string): boolean {
  if (name !== ZOD_NAMESPACE.local) return false;
  const parent = parentOf(identifier);
  return (
    parent !== undefined &&
    ((parent['type'] === 'MemberExpression' && parent['object'] === identifier) ||
      (parent['type'] === 'TSQualifiedName' && parent['left'] === identifier))
  );
}
