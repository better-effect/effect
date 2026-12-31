import type { Context, Node, Variable } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord, nameOrValueOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calleeOfCall } from '../../kit/call-shapes.ts';
import { importedNames, resolvesToImport, scopeOf, variableNamed } from '../../kit/imports.ts';

export type CliModule = 'Command' | 'Flag' | 'Argument';
export interface CliMember {
  readonly module: CliModule;
  readonly member: string;
}
export interface CliBindings {
  readonly imports: ReadonlyMap<string, { readonly source: string; readonly imported: string }>;
  readonly program: NodeRecord;
}
export type PlatformBindings = ReadonlyMap<string, string>;

export const PLATFORM_SOURCE = '@effect/platform-node';

const CLI_SOURCES: ReadonlySet<string> = new Set([
  'effect/cli',
  'effect/unstable/cli',
  'effect/unstable/cli/Command',
  'effect/unstable/cli/Flag',
  'effect/unstable/cli/Argument',
]);

export function cliBindingsOf(program: Node): CliBindings {
  const found = new Map<string, { source: string; imported: string }>();
  const imports = importedNames(program);
  for (const [local, entry] of imports) {
    if (CLI_SOURCES.has(entry.source)) found.set(local, entry);
  }
  return { imports: found, program: asRecord(program) };
}

function importedModule(source: string, imported: string): CliModule | undefined {
  if (source.endsWith('/Command') || (source.endsWith('/cli') && imported === 'Command')) {
    return 'Command';
  }
  if (source.endsWith('/Flag') || (source.endsWith('/cli') && imported === 'Flag')) return 'Flag';
  if (source.endsWith('/Argument') || (source.endsWith('/cli') && imported === 'Argument')) {
    return 'Argument';
  }
  return undefined;
}

function rootOf(node: NodeRecord): NodeRecord | undefined {
  if (node['type'] === 'Identifier') return node;
  return node['type'] === 'MemberExpression' && isRecord(node['object'])
    ? rootOf(node['object'])
    : undefined;
}

function moduleOf(
  context: Context,
  bindings: CliBindings,
  node: NodeRecord,
): CliModule | undefined {
  const root = rootOf(node);
  if (root === undefined) return undefined;
  const local = identifierName(root);
  if (local === undefined || !resolvesToImport(scopeOf(context, root), local)) return undefined;
  const entry = bindings.imports.get(local);
  if (entry === undefined) return undefined;
  const path = entry.source.split('/').at(-1);
  if (entry.imported === '*') {
    return path === 'Command' || path === 'Flag' || path === 'Argument'
      ? path
      : moduleFromPath(node, root);
  }
  return importedModule(entry.source, entry.imported);
}

function moduleFromPath(node: NodeRecord, root: NodeRecord): CliModule | undefined {
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const moduleName = memberPathName(node, root);
  return moduleName === 'Command' || moduleName === 'Flag' || moduleName === 'Argument'
    ? moduleName
    : undefined;
}

function memberPathName(node: NodeRecord, root: NodeRecord): string | undefined {
  if (node['object'] === root) return nameOrValueOf(node['property']);
  const object = node['object'];
  if (!isRecord(object) || object['type'] !== 'MemberExpression') return undefined;
  return nameOrValueOf(object['property']);
}

export function cliMemberOf(
  context: Context,
  bindings: CliBindings,
  callee: NodeRecord,
): CliMember | undefined {
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const object = callee['object'];
  if (!isRecord(object)) return undefined;
  const module = moduleOf(context, bindings, object);
  const member = nameOrValueOf(callee['property']);
  return module === undefined || member === undefined ? undefined : { module, member };
}

export function calleeOf(call: NodeRecord): NodeRecord {
  return isRecord(call['callee']) ? call['callee'] : call;
}

export function stringLiteral(node: NodeRecord | undefined): string | undefined {
  return node?.['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

export function receiverOf(node: NodeRecord, property: string): NodeRecord | undefined {
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = node['object'];
  return nameOrValueOf(node['property']) === property && isRecord(object) ? object : undefined;
}

export function cliCallOf(
  context: Context,
  bindings: CliBindings,
  call: NodeRecord,
): CliMember | undefined {
  const callee = calleeOfCall(call);
  return callee === undefined ? undefined : cliMemberOf(context, bindings, callee);
}

export function isCommandCall(
  context: Context,
  bindings: CliBindings,
  call: NodeRecord,
  name: string,
): boolean {
  const member = cliCallOf(context, bindings, call);
  return member?.module === 'Command' && member.member === name;
}

export function platformBindingsOf(program: NodeRecord): PlatformBindings {
  const found = new Map<string, string>();
  for (const statement of nodesOf(program['body'])) {
    if (
      statement['type'] !== 'ImportDeclaration' ||
      nameOrValueOf(statement['source']) !== PLATFORM_SOURCE
    )
      continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      if (specifier['type'] !== 'ImportSpecifier') continue;
      const local = nameOrValueOf(specifier['local']);
      const imported = nameOrValueOf(specifier['imported']);
      if (local !== undefined && imported !== undefined) found.set(local, imported);
    }
  }
  return found;
}

export function platformNameOf(
  context: Context,
  bindings: PlatformBindings,
  node: NodeRecord,
): string | undefined {
  const local = identifierName(node);
  if (local === undefined || !resolvesToImport(scopeOf(context, node), local)) return undefined;
  return bindings.get(local);
}

export function definitionOf(
  context: Context,
  identifier: NodeRecord,
): Variable['defs'][number] | undefined {
  const name = identifierName(identifier);
  return name === undefined
    ? undefined
    : variableNamed(scopeOf(context, identifier), name)?.defs.at(0);
}

export function declaratorBoundTo(
  context: Context,
  identifier: NodeRecord,
): NodeRecord | undefined {
  const definition = definitionOf(context, identifier);
  const node: unknown = definition?.type === 'Variable' ? definition.node : undefined;
  return isRecord(node) ? node : undefined;
}
