import type { Context, Node } from '@oxlint/plugins';
import { asRecord, descendantsInOrder, isRecord, nameOrValueOf, nodesOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { importDeclarations, isImportedCallee } from './imports.ts';

export const BE_PACKAGES: readonly string[] = Object.freeze([
  'core',
  'schedule',
  'cache',
  'wire',
  'sync',
  'stream',
  'schema',
  'config',
  'otel',
  'opentelemetry',
  'test',
]);

export interface BeName {
  readonly pkg: string;
  readonly name: string;
}

const SCOPE_PREFIX = '@better-effect/';
const KIT_PREFIX = '@better-effect/kit/';

function packageOfSource(source: string, packages: readonly string[]): string | undefined {
  const scoped = source.startsWith(SCOPE_PREFIX) ? source.slice(SCOPE_PREFIX.length) : undefined;
  const pkg = source.startsWith(KIT_PREFIX) ? source.slice(KIT_PREFIX.length) : scoped;
  return pkg !== undefined && packages.includes(pkg) ? pkg : undefined;
}

function sourceOf(declaration: NodeRecord): string | undefined {
  const source = declaration['source'];
  return isRecord(source) && typeof source['value'] === 'string' ? source['value'] : undefined;
}

function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  return nodesOf(declaration['specifiers']);
}

function valueImports(
  program: Node,
  packages: readonly string[],
): readonly (readonly [NodeRecord, string])[] {
  return importDeclarations(program).flatMap((declaration) => {
    const source = sourceOf(declaration);
    const pkg = source === undefined ? undefined : packageOfSource(source, packages);
    if (pkg === undefined || declaration['importKind'] === 'type') return [];
    return specifiersOf(declaration).map((specifier) => [specifier, pkg] as const);
  });
}

export function betterEffectNames(program: Node): ReadonlyMap<string, BeName> {
  return importedNames(program, BE_PACKAGES);
}

export function importedNames(
  program: Node,
  packages: readonly string[],
): ReadonlyMap<string, BeName> {
  const found = new Map<string, BeName>();
  for (const [specifier, pkg] of valueImports(program, packages)) {
    if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type') continue;
    const entry = valueSpecifierName(specifier, pkg);
    if (entry !== undefined) found.set(entry[0], entry[1]);
  }
  return found;
}

function valueSpecifierName(
  specifier: NodeRecord,
  pkg: string,
): readonly [string, BeName] | undefined {
  const local = nameOrValueOf(specifier['local']);
  const imported = nameOrValueOf(specifier['imported']) ?? local;
  return local !== undefined && imported !== undefined
    ? [local, { pkg, name: imported }]
    : undefined;
}

export function betterEffectNamespaces(program: Node): ReadonlyMap<string, string> {
  return importedNamespaces(program, BE_PACKAGES);
}

export function importedNamespaces(
  program: Node,
  packages: readonly string[],
): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const [specifier, pkg] of valueImports(program, packages)) {
    if (specifier['type'] !== 'ImportNamespaceSpecifier') continue;
    const local = nameOrValueOf(specifier['local']);
    if (local !== undefined) found.set(local, pkg);
  }
  return found;
}

export function visibleBeCallee(
  context: Context,
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): BeName | undefined {
  const found = beCallee(callee, names, namespaces);
  if (found === undefined || !isRecord(callee)) return undefined;
  return isImportedCallee(context, callee) ? found : undefined;
}

export function beCallee(
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): BeName | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return names.get(String(callee['name']));
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const object = callee['object'];
  const property = callee['property'];
  if (!isRecord(object) || object['type'] !== 'Identifier') return undefined;
  if (!isRecord(property) || property['type'] !== 'Identifier') return undefined;
  const pkg = namespaces.get(String(object['name']));
  return pkg === undefined ? undefined : { pkg, name: String(property['name']) };
}

export function isBeCall(
  node: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  pkg: string,
  exportName: string,
): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = beCallee(node['callee'], names, namespaces);
  return callee?.pkg === pkg && callee.name === exportName;
}

export type ImportedCallMatcher = (node: NodeRecord, exportName: string) => boolean;

export function importedCallMatcher(context: Context, program: Node): ImportedCallMatcher {
  const names = betterEffectNames(program);
  const namespaces = betterEffectNamespaces(program);
  return (node, exportName) => {
    if (node['type'] !== 'CallExpression') return false;
    return visibleBeCallee(context, node['callee'], names, namespaces)?.name === exportName;
  };
}

export function importedCallsOf(
  context: Context,
  program: Node,
  exportName: string,
): readonly NodeRecord[] {
  const matches = importedCallMatcher(context, program);
  return descendantsInOrder(asRecord(program)).filter((node) => matches(node, exportName));
}

export function importsEffect(program: Node): boolean {
  return importDeclarations(program).some((declaration) => {
    const source = sourceOf(declaration);
    return (
      source !== undefined &&
      (source === 'effect' || source.startsWith('effect/') || source.startsWith('@effect/'))
    );
  });
}
