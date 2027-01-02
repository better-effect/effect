import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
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
import type { GeneratedName, KnownName, ModuleFate } from '../../mapping/entry-types.ts';

export const PACKAGE_ORDER: readonly string[] = Object.freeze([
  '@better-effect/core',
  '@better-effect/schedule',
  '@better-effect/cache',
  '@better-effect/wire',
  '@better-effect/sync',
  '@better-effect/test',
  '@better-effect/schema',
]);

export const ZOD_NAMESPACE: Readonly<{ local: 'z'; source: 'zod/mini' }> = Object.freeze({
  local: 'z',
  source: 'zod/mini',
});

export type ImportStyle = 'packages' | 'kit';

export const DEFAULT_IMPORT_STYLE: ImportStyle = 'packages';

const PACKAGE_PREFIX = '@better-effect/';
const KIT_SOURCE = '@better-effect/kit';

export function sourceFor(pkg: string, style: ImportStyle): string {
  if (style === 'packages' || pkg === '@better-effect/core') {
    return style === 'packages' ? pkg : KIT_SOURCE;
  }
  return `${KIT_SOURCE}/${pkg.slice(PACKAGE_PREFIX.length)}`;
}

export function styleForMaker(declarations: readonly NodeRecord[]): ImportStyle | undefined {
  for (const declaration of declarations) {
    const source = stringValue(declaration['source']);
    if (source === '@better-effect/kit' || source.startsWith('@better-effect/kit/')) return 'kit';
    if (
      PACKAGE_ORDER.includes(source) ||
      source === '@better-effect/core' ||
      /^@better-effect\/(?:config|sql-pg|kernel)(?:\/|$)/u.test(source)
    ) {
      return 'packages';
    }
  }
  return undefined;
}

export const GENERATED_BY_NAME: ReadonlyMap<string, GeneratedName> = new Map(
  GENERATED_NAMES.map((entry) => [entry.name, entry]),
);
export const RETIRED: ReadonlySet<string> = new Set(RETIRED_NAMES);

export const KNOWN_BY_NAME: ReadonlyMap<string, KnownName> = new Map(
  [...KNOWN_NAMES, ...SCHEMA_NAMES].map((entry) => [entry.name, entry]),
);
export function knownFromAlias(alias: string): KnownName | undefined {
  const base = aliasBase(alias);
  const known = base === undefined ? undefined : KNOWN_BY_NAME.get(base);
  return known === undefined || known.typeOnly ? undefined : known;
}

export function knownFor(name: string): KnownName | undefined {
  return KNOWN_BY_NAME.get(name) ?? knownFromAlias(name);
}

export const MODULES_WITH_ENTRIES: ReadonlySet<string> = new Set(
  MAPPING.map((entry) => entry.module).filter((module) => !BARE_IMPORT_MODULES.has(module)),
);

export type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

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
  readonly pkg: string;
  readonly source: string;
  readonly generated: boolean;
  readonly kind: 'type' | 'value';
  readonly names: string[];
}

export function stringValue(node: unknown): string {
  return isRecord(node) && typeof node['value'] === 'string' ? node['value'] : '';
}

export function isEffectSource(source: string): boolean {
  return source === 'effect' || source.startsWith('effect/');
}

export function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(declaration['specifiers']) ? nodesOf(declaration['specifiers']) : [];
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

export function withLineBreak(text: string, end: number): number {
  if (text.startsWith('\r\n', end)) return end + 2;
  return text.startsWith('\n', end) ? end + 1 : end;
}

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
  const names = [...group.names].toSorted();
  const keyword = group.kind === 'type' ? 'import type' : 'import';
  return `${keyword} { ${names.join(', ')} } from '${group.source}';`;
}

function accessOn(node: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(node);
  if (parent === undefined) return undefined;
  const reads =
    (parent['type'] === 'MemberExpression' && parent['object'] === node) ||
    (parent['type'] === 'TSQualifiedName' && parent['left'] === node);
  return reads ? parent : undefined;
}

export function useAt(
  identifier: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): { readonly node: NodeRecord; readonly module: string; readonly member: string } | undefined {
  let current: NodeRecord = identifier;
  for (;;) {
    const resolved = resolveEffectMember(asNode(current), bindings);
    if (resolved !== undefined && resolved.module !== '*') return { node: current, ...resolved };
    const parent = accessOn(current);
    if (parent === undefined) return undefined;
    current = parent;
  }
}

export function isNamespaceUse(identifier: NodeRecord, name: string): boolean {
  if (!MODULES_WITH_ENTRIES.has(name) || name in globalThis) return false;
  return accessOn(identifier) !== undefined;
}

export function moduleFate(module: string): string {
  return fateText(fateOf(module));
}

export function fateText(fate: ModuleFate | undefined): string {
  return fate === undefined ? 'unmapped' : `${fate.disposition}: ${fate.target}`;
}

export function reexportFindings(program: NodeRecord, into: Finding[]): void {
  for (const statement of nodesOf(program['body'])) {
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

export function isZodNamespaceUse(identifier: NodeRecord, name: string): boolean {
  if (name !== ZOD_NAMESPACE.local) return false;
  return accessOn(identifier) !== undefined;
}
