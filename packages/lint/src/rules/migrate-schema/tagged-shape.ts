import type { SourceCode } from '@oxlint/plugins';
import {
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isCallNode, listOf, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import type { CallNode } from '../../kit/node-guards.ts';
import { nameOf, schemaMember } from './model.ts';
import type { Bindings } from './model.ts';

const TAG_KEY = '_tag';
const ZOD_NAME = 'z';
const ZOD_SOURCES: ReadonlySet<string | undefined> = new Set(['zod', 'zod/mini']);

export const KIND_KEY = 'kind';

export type TaggedMember = 'TaggedStruct' | 'TaggedUnion' | 'toTaggedUnion' | 'Union';

export interface SchemaFile {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
}

export interface Variant {
  readonly tag: string;
  readonly tagText: string;
  readonly fields: NodeRecord;
}

export function isTaggedMember(name: string | undefined): name is TaggedMember {
  return (
    name === 'TaggedStruct' ||
    name === 'TaggedUnion' ||
    name === 'toTaggedUnion' ||
    name === 'Union'
  );
}

export function textOf(file: SchemaFile, node: NodeRecord): string {
  const [start, end] = rangeOf(node);
  return file.sourceCode.text.slice(start, end);
}

export function taggedMemberOf(file: SchemaFile, call: CallNode): TaggedMember | undefined {
  const member = schemaMember(call.callee, file.bindings, 'Schema');
  return isTaggedMember(member) ? member : undefined;
}

export function isSchemaCall(
  file: SchemaFile,
  node: unknown,
  member: TaggedMember,
): node is CallNode {
  return isCallNode(node) && taggedMemberOf(file, node) === member;
}

function bindsZod(specifier: NodeRecord): boolean {
  if (specifier['importKind'] === 'type') return false;
  return (
    specifier['type'] === 'ImportNamespaceSpecifier' ||
    nameOrValueOf(specifier['imported']) === ZOD_NAME
  );
}

function isZodImport(definition: unknown): boolean {
  const specifier = isRecord(definition) ? definition['node'] : undefined;
  if (!isRecord(specifier) || !bindsZod(specifier)) return false;
  const declaration = parentOf(specifier);
  return (
    declaration?.['type'] === 'ImportDeclaration' &&
    declaration['importKind'] !== 'type' &&
    ZOD_SOURCES.has(nameOrValueOf(declaration['source']))
  );
}

export function isZodName(file: SchemaFile, node: NodeRecord): boolean {
  const variable = visibleVariable(scopeAt(file.sourceCode, node), ZOD_NAME);
  return listOf(variable?.defs).every(isZodImport);
}

export function isZodCall(file: SchemaFile, node: unknown, member: string): node is CallNode {
  return (
    isCallNode(node) &&
    node.callee.type === 'MemberExpression' &&
    nameOf(node.callee['object']) === ZOD_NAME &&
    nameOf(node.callee['property']) === member &&
    isZodName(file, node)
  );
}

function isPlainProperty(property: NodeRecord): boolean {
  return (
    property['type'] === 'Property' &&
    property['computed'] !== true &&
    property['kind'] === 'init' &&
    property['method'] !== true &&
    nameOrValueOf(property['key']) !== undefined
  );
}

function plainPropertiesOf(node: unknown): readonly NodeRecord[] | undefined {
  if (!isRecord(node) || node['type'] !== 'ObjectExpression') return undefined;
  const properties = nodesOf(node['properties']);
  return properties.every(isPlainProperty) ? properties : undefined;
}

function hasPlainFields(node: unknown): node is NodeRecord {
  const names = plainPropertiesOf(node)?.map((property) => nameOrValueOf(property['key']));
  return names !== undefined && !names.includes(KIND_KEY) && !names.includes(TAG_KEY);
}

export function variantOf(file: SchemaFile, call: CallNode): Variant | undefined {
  const [tagNode, fields] = call.arguments;
  if (call.arguments.length !== 2 || tagNode === undefined) return undefined;
  const tag = stringTextOf(tagNode);
  if (tag === undefined || !hasPlainFields(fields)) return undefined;
  return { tag, tagText: textOf(file, tagNode), fields };
}

function caseOf(file: SchemaFile, property: NodeRecord): Variant | undefined {
  const { key, value } = property;
  const tag = nameOrValueOf(key);
  if (tag === undefined || !isRecord(key) || !hasPlainFields(value)) return undefined;
  const tagText = key['type'] === 'Identifier' ? `'${tag}'` : textOf(file, key);
  return { tag, tagText, fields: value };
}

export function casesOf(file: SchemaFile, call: CallNode): readonly Variant[] | undefined {
  if (call.arguments.length !== 1) return undefined;
  const properties = plainPropertiesOf(call.arguments[0]) ?? [];
  const cases = properties.flatMap((property) => caseOf(file, property) ?? []);
  const tags = new Set(cases.map(({ tag }) => tag));
  return cases.length > 0 && tags.size === properties.length ? cases : undefined;
}

function migratedTagOf(file: SchemaFile, call: CallNode): string | undefined {
  const [shape] = call.arguments;
  if (!isZodCall(file, call, 'object') || !isRecord(shape)) return undefined;
  const [first] = nodesOf(shape['properties']);
  if (first === undefined || nameOrValueOf(first['key']) !== KIND_KEY) return undefined;
  const { value } = first;
  return isZodCall(file, value, 'literal') ? stringTextOf(value.arguments[0]) : undefined;
}

export function constInitOf(file: SchemaFile, identifier: NodeRecord): unknown {
  const scope = scopeAt(file.sourceCode, identifier);
  const variable = visibleVariable(scope, String(identifier['name']));
  const values = listOf(variable?.defs)
    .filter(isRecord)
    .filter((definition) => definition['type'] === 'Variable');
  const [definition] = values;
  if (values.length !== 1 || !isRecord(definition?.['node'])) return undefined;
  return definition['node']['init'];
}

function memberCallOf(file: SchemaFile, element: unknown): CallNode | undefined {
  const isName = isRecord(element) && element['type'] === 'Identifier';
  const value = isName ? constInitOf(file, element) : element;
  return isCallNode(value) ? value : undefined;
}

export function isTaggedElement(file: SchemaFile, element: unknown): boolean {
  const call = memberCallOf(file, element);
  if (call === undefined) return false;
  return isSchemaCall(file, call, 'TaggedStruct') || migratedTagOf(file, call) !== undefined;
}

function tagOf(file: SchemaFile, call: CallNode): string | undefined {
  return isSchemaCall(file, call, 'TaggedStruct')
    ? variantOf(file, call)?.tag
    : migratedTagOf(file, call);
}

export function elementsOf(call: CallNode): readonly unknown[] {
  const [array] = call.arguments;
  return array?.type === 'ArrayExpression' ? listOf(array['elements']) : [];
}

export function membersOf(file: SchemaFile, call: CallNode): readonly CallNode[] | undefined {
  const elements = elementsOf(call);
  const members = elements.flatMap((element) => memberCallOf(file, element) ?? []);
  const tags = new Set(members.flatMap((member) => tagOf(file, member) ?? []));
  const isMapped = call.arguments.length === 1 && tags.size === elements.length;
  return isMapped && elements.length > 0 ? members : undefined;
}

export function pipeOf(file: SchemaFile, union: CallNode): CallNode | undefined {
  const member = parentOf(union);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== union) return undefined;
  const pipe = parentOf(member);
  if (nameOf(member['property']) !== 'pipe' || !isCallNode(pipe)) return undefined;
  return isSchemaCall(file, pipe.arguments[0], 'toTaggedUnion') ? pipe : undefined;
}

export function isTagPipe(pipe: CallNode): boolean {
  const [step] = pipe.arguments;
  return (
    pipe.arguments.length === 1 &&
    isCallNode(step) &&
    step.arguments.length === 1 &&
    stringTextOf(step.arguments[0]) === TAG_KEY
  );
}

export function isPipedStep(file: SchemaFile, step: CallNode): boolean {
  const pipe = parentOf(step);
  if (!isCallNode(pipe) || pipe.arguments[0] !== step) return false;
  const union = pipe.callee['object'];
  return isSchemaCall(file, union, 'Union') && pipeOf(file, union) === pipe;
}
