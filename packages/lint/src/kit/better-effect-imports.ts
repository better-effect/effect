import type { Context, Node } from '@oxlint/plugins';
import { asRecord, descendantsInOrder, isRecord, nameOrValueOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { importDeclarations, isImportedCallee } from './imports.ts';

/** Better-effect packages whose imports the backlog rules recognise (`@better-effect/<pkg>` and `@better-effect/kit/<pkg>`). */
export const BE_PACKAGES: readonly string[] = [
  'core',
  'schedule',
  'cache',
  'wire',
  'sync',
  'stream',
  'schema',
  'config',
  'otel',
  'test',
];

/** A better-effect export a local name is bound to. */
export interface BeName {
  readonly pkg: string;
  readonly name: string;
}

const SCOPE_PREFIX = '@better-effect/';
const KIT_PREFIX = '@better-effect/kit/';

/** Package of a better-effect module specifier (`@better-effect/<pkg>` or `@better-effect/kit/<pkg>`), or undefined. */
function packageOfSource(source: string): string | undefined {
  const pkg = source.startsWith(KIT_PREFIX)
    ? source.slice(KIT_PREFIX.length)
    : source.startsWith(SCOPE_PREFIX)
      ? source.slice(SCOPE_PREFIX.length)
      : undefined;
  return pkg !== undefined && BE_PACKAGES.includes(pkg) ? pkg : undefined;
}

function sourceOf(declaration: NodeRecord): string | undefined {
  const source = declaration['source'];
  return isRecord(source) && typeof source['value'] === 'string' ? source['value'] : undefined;
}

function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  const specifiers = declaration['specifiers'];
  return Array.isArray(specifiers) ? (specifiers as readonly NodeRecord[]).filter(isRecord) : [];
}

/** Each specifier of every non-type import declaration of a recognised package, paired with that package. */
function betterEffectSpecifiers(program: Node): readonly (readonly [NodeRecord, string])[] {
  return importDeclarations(program).flatMap((declaration) => {
    const source = sourceOf(declaration);
    const pkg = source === undefined ? undefined : packageOfSource(source);
    if (pkg === undefined || declaration['importKind'] === 'type') return [];
    return specifiersOf(declaration).map((specifier) => [specifier, pkg] as const);
  });
}

/** Local name to the better-effect export it imports: value imports of both specifier styles, alias aware, type-only skipped. */
export function betterEffectNames(program: Node): ReadonlyMap<string, BeName> {
  const found = new Map<string, BeName>();
  for (const [specifier, pkg] of betterEffectSpecifiers(program)) {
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

/** Local namespace name (`import * as be from '@better-effect/core'`) to its package. */
export function betterEffectNamespaces(program: Node): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const [specifier, pkg] of betterEffectSpecifiers(program)) {
    if (specifier['type'] !== 'ImportNamespaceSpecifier') continue;
    const local = nameOrValueOf(specifier['local']);
    if (local !== undefined) found.set(local, pkg);
  }
  return found;
}

/** The better-effect export a callee names: an Identifier or `ns.member`. */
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

/** True when `node` is a call expression whose callee is export `exportName` of package `pkg`. */
export function isBeCall(
  node: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  pkg: string,
  exportName: string,
): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = beCallee(node['callee'], names, namespaces);
  return callee !== undefined && callee.pkg === pkg && callee.name === exportName;
}

/** Tells whether a node is a call of the better-effect export of that name. */
export type ImportedCallMatcher = (node: NodeRecord, exportName: string) => boolean;

/** Matcher of the calls of better-effect exports imported by the file of `program`, shadowed names excluded. */
export function importedCallMatcher(context: Context, program: Node): ImportedCallMatcher {
  const names = betterEffectNames(program);
  const namespaces = betterEffectNamespaces(program);
  return (node, exportName) => {
    if (node['type'] !== 'CallExpression') return false;
    const callee = node['callee'];
    const found = beCallee(callee, names, namespaces);
    return found?.name === exportName && isRecord(callee) && isImportedCallee(context, callee);
  };
}

/** The calls of the better-effect export `exportName` in the file, each call before the calls inside it, in source order. */
export function importedCallsOf(
  context: Context,
  program: Node,
  exportName: string,
): readonly NodeRecord[] {
  const matches = importedCallMatcher(context, program);
  return descendantsInOrder(asRecord(program)).filter((node) => matches(node, exportName));
}

/** True when the file imports `effect`, `effect/*` or `@effect/*`. */
export function importsEffect(program: Node): boolean {
  return importDeclarations(program).some((declaration) => {
    const source = sourceOf(declaration);
    return (
      source !== undefined &&
      (source === 'effect' || source.startsWith('effect/') || source.startsWith('@effect/'))
    );
  });
}
