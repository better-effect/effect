import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  identifierName,
  isRecord,
  keyTextOf,
  nameOrValueOf,
  nodesOf,
  parentOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { writtenApartFromDeclaration } from '../../kit/core-callee.ts';
import { enclosingFunction } from '../../kit/core-ops.ts';
import { declaredNames } from '../../kit/emitted-names.ts';
import { importDeclarations, scopeOf, variableNamed } from '../../kit/imports.ts';
import { childOf } from '../../kit/node-guards.ts';
import { PAYLOAD_KEYS } from '../no-unwrap-as-throw/built-result.ts';
import type { CauseRead } from './reads.ts';

const SOURCES: ReadonlySet<string> = new Set([
  '@better-effect/core',
  '@better-effect/kernel',
  '@better-effect/kit/core',
]);
const HELPER = 'causeOf';

export interface Access {
  readonly local: string;
  readonly after?: NodeRecord;
  readonly addition?: string;
}

function eligibleImports(program: Node): readonly NodeRecord[] {
  return importDeclarations(program).filter((entry) =>
    SOURCES.has(stringTextOf(entry['source']) ?? ''),
  );
}

function safeName(context: Context, program: Node): string {
  const names = new Set(declaredNames(context.sourceCode));
  for (const entry of importDeclarations(program)) {
    for (const specifier of nodesOf(entry['specifiers'])) {
      const name = identifierName(specifier['local']);
      if (name !== undefined) names.add(name);
    }
  }
  for (const use of context.sourceCode.scopeManager.globalScope?.through ?? []) {
    names.add(use.identifier.name);
  }
  let name = HELPER;
  for (let index = 1; names.has(name); index += 1) {
    name = index === 1 ? `${HELPER}Op` : `${HELPER}Op${String(index)}`;
  }
  return name;
}

function namedValues(entry: NodeRecord): readonly NodeRecord[] {
  if (entry['importKind'] === 'type') return [];
  return nodesOf(entry['specifiers']).filter(
    (specifier) => specifier['type'] === 'ImportSpecifier' && specifier['importKind'] !== 'type',
  );
}

function visibleAccess(
  context: Context,
  node: NodeRecord,
  helpers: readonly NodeRecord[],
): Access | undefined {
  for (const helper of helpers) {
    const local = identifierName(helper['local']);
    if (local === undefined) continue;
    const binding = variableNamed(scopeOf(context, node), local);
    if (binding?.defs.length === 1 && binding.defs[0]?.node === asNode(helper)) return { local };
  }
  return undefined;
}

export function accessAt(context: Context, program: Node, node: NodeRecord): Access | undefined {
  const entries = eligibleImports(program);
  const entry = entries.at(-1);
  if (entry === undefined) return undefined;
  const named = entries.flatMap(namedValues);
  const helpers = named.filter((specifier) => nameOrValueOf(specifier['imported']) === HELPER);
  if (helpers.length > 0) return visibleAccess(context, node, helpers);
  const local = safeName(context, program);
  const spec = local === HELPER ? HELPER : `${HELPER} as ${local}`;
  const last = named.at(-1);
  if (last !== undefined) return { local, after: last, addition: `, ${spec}` };
  const end = context.sourceCode.text.includes('\r\n') ? '\r\n' : '\n';
  const source = stringTextOf(entry['source']);
  if (source === undefined) return undefined;
  return { local, after: entry, addition: `${end}import { ${spec} } from '${source}';` };
}

function annotation(node: unknown): NodeRecord | undefined {
  if (!isRecord(node)) return undefined;
  const field = childOf(node, 'typeAnnotation');
  return field === undefined ? undefined : childOf(field, 'typeAnnotation');
}

function returnsUnknown(node: NodeRecord): boolean {
  const owner = enclosingFunction(node);
  const result = owner === undefined ? undefined : childOf(owner, 'returnType');
  return result !== undefined && childOf(result, 'typeAnnotation')?.['type'] === 'TSUnknownKeyword';
}

function acceptsUnknown(node: NodeRecord, statement: boolean): boolean {
  if (statement) return returnsUnknown(node);
  const parent = parentOf(node);
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) {
    return annotation(parent['id'])?.['type'] === 'TSUnknownKeyword';
  }
  return parent?.['type'] === 'ReturnStatement' && returnsUnknown(node);
}

function isArrayType(type: NodeRecord | undefined): boolean {
  if (type?.['type'] === 'TSArrayType') return true;
  if (type?.['type'] !== 'TSTypeOperator' || type['operator'] !== 'readonly') return false;
  return childOf(type, 'typeAnnotation')?.['type'] === 'TSArrayType';
}

function keepsErrorsType(field: NodeRecord): boolean {
  const key = keyTextOf(field);
  if (key === undefined) return false;
  return key !== 'errors' || isArrayType(annotation(field));
}

function kindOf(member: NodeRecord): string | undefined {
  const fields = nodesOf(member['members']);
  if (!fields.every(keepsErrorsType)) return undefined;
  const tag = fields.find((field) => keyTextOf(field) === 'kind');
  const kind = stringTextOf(annotation(tag)?.['literal']);
  if (kind === undefined || tag?.['optional'] === true) return undefined;
  const payload = PAYLOAD_KEYS.get(kind);
  const required = fields.some(
    (field) => keyTextOf(field) === payload && field['optional'] !== true,
  );
  return required ? kind : undefined;
}

function covers(parameter: unknown, kinds: readonly string[]): boolean {
  const type = annotation(parameter);
  if (type?.['type'] !== 'TSUnionType') return false;
  const members = nodesOf(type['types']).map(kindOf);
  return members.length === kinds.length && kinds.every((kind) => members.includes(kind));
}

function resultParameter(context: Context, parameter: unknown): boolean {
  const name = annotation(parameter);
  if (name?.['type'] !== 'TSTypeReference') return false;
  const local = identifierName(name['typeName']);
  if (local === undefined) return false;
  const binding = variableNamed(scopeOf(context, name), local);
  if (binding?.defs.length !== 1) return false;
  const imported = binding.defs[0]?.node;
  return eligibleImports(context.sourceCode.ast)
    .flatMap((entry) => nodesOf(entry['specifiers']))
    .some(
      (specifier) =>
        asNode(specifier) === imported && nameOrValueOf(specifier['imported']) === 'Result',
    );
}

function stableParameter(context: Context, node: NodeRecord, read: CauseRead): boolean {
  const variable = variableNamed(scopeOf(context, node), read.result);
  if (variable?.defs.length !== 1 || writtenApartFromDeclaration(variable)) return false;
  const definition = variable.defs[0];
  if (definition?.type !== 'Parameter') return false;
  if (covers(definition.name, read.kinds)) return true;
  return read.statement && resultParameter(context, definition.name);
}

export function canReplace(context: Context, node: NodeRecord, read: CauseRead): boolean {
  if (read.wrapper !== '' || read.result.includes('.')) return false;
  if (!read.statement && read.kinds.length !== 2) return false;
  if (!acceptsUnknown(node, read.statement)) return false;
  if (context.sourceCode.getCommentsInside(asNode(node)).length > 0) return false;
  return stableParameter(context, node, read);
}
