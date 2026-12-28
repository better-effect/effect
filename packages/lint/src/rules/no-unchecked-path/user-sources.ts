import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  identifierName,
  isInside,
  isRecord,
  nodesOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames, resolvesToImport, scopeOf } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf, visibleVariable } from '../../kit/node-guards.ts';
import { globalRoots } from '../../kit/platform-globals.ts';

export interface FileReading {
  readonly context: Context;
  readonly imports: ReadonlyMap<string, ImportedName>;
  readonly processGlobals: ReadonlySet<NodeRecord>;
}

const PROCESS_GLOBAL: ReadonlySet<string> = new Set(['process']);

const PROCESS_MODULES: ReadonlySet<string> = new Set(['node:process', 'process']);

export const MODULE_HOLDERS: ReadonlySet<string> = new Set(['default', '*']);

const REQUEST_NAMES: ReadonlySet<string> = new Set(['req', 'request']);

const EVENT_NAMES: ReadonlySet<string> = new Set(['event']);

export const ARGUMENT_VECTOR = 'argv';

const REQUEST_PARTS: ReadonlySet<string> = new Set([
  'params',
  'param',
  'query',
  'queries',
  'body',
  'parseBody',
  'url',
  'header',
  'headers',
  'cookies',
  'json',
  'text',
  'formData',
]);

const EVENT_PARTS: ReadonlySet<string> = new Set([
  'body',
  'pathParameters',
  'queryStringParameters',
  'multiValueQueryStringParameters',
  'rawPath',
  'rawQueryString',
  'headers',
  'cookies',
  'Records',
]);

export function readingOf(context: Context, program: Node): FileReading {
  const { globalScope } = context.sourceCode.scopeManager;
  const roots = globalScope ? globalRoots(globalScope, PROCESS_GLOBAL) : [];
  return {
    context,
    imports: importedNames(program),
    processGlobals: new Set(roots.map(({ node }) => node)),
  };
}

export function textOf(reading: FileReading, node: NodeRecord): string {
  return reading.context.sourceCode.getText(asNode(node));
}

export function bare(node: unknown): NodeRecord | undefined {
  const target = unwrapped(node);
  return target?.['type'] === 'ChainExpression' ? unwrapped(target['expression']) : target;
}

export function importOf(reading: FileReading, node: unknown): ImportedName | undefined {
  const target = bare(node);
  const name = identifierName(target);
  if (name === undefined || target === undefined) return undefined;
  const entry = reading.imports.get(name);
  return entry !== undefined && resolvesToImport(scopeOf(reading.context, target), name)
    ? entry
    : undefined;
}

export function isGlobalNamed(
  reading: FileReading,
  node: unknown,
  names: ReadonlySet<string>,
): boolean {
  const name = identifierName(node);
  if (name === undefined || !isRecord(node) || !names.has(name)) return false;
  const variable = visibleVariable(scopeOf(reading.context, node), name);
  return variable === undefined || variable.defs.length === 0;
}

export function staticKey(node: unknown): string | undefined {
  const target = unwrapped(node);
  const value = target?.['type'] === 'Literal' ? target['value'] : undefined;
  return typeof value === 'number' ? String(value) : stringTextOf(target);
}

export function memberName(member: NodeRecord): string | undefined {
  const property = member['property'];
  return member['computed'] === true ? staticKey(property) : identifierName(property);
}

export function keyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['computed'] === true) return staticKey(key);
  return identifierName(key) ?? staticKey(key);
}

export function patternProperty(pattern: unknown, name: NodeRecord): NodeRecord | undefined {
  const properties = isRecord(pattern) ? nodesOf(pattern['properties']) : [];
  return properties.find((entry) => entry['type'] === 'Property' && isInside(name, entry));
}

export interface Constant {
  readonly declarator: NodeRecord;
  readonly name: NodeRecord;
}

export function constantOf(reading: FileReading, node: NodeRecord): Constant | undefined {
  const variable = visibleVariable(scopeOf(reading.context, node), String(node['name']));
  const definitions = variable?.defs ?? [];
  const [definition] = definitions;
  if (definitions.length !== 1 || definition?.type !== 'Variable') return undefined;
  const declarator: unknown = definition.node;
  const name: unknown = definition.name;
  if (!isRecord(declarator) || !isRecord(name)) return undefined;
  const declaration = declarator['parent'];
  return isRecord(declaration) && declaration['kind'] === 'const'
    ? { declarator, name }
    : undefined;
}

interface Definition {
  readonly type: string;
  readonly node: unknown;
  readonly name: unknown;
}

function isPlainParameter(definition: Definition): boolean {
  const { node, name, type } = definition;
  if (type !== 'Parameter' || !isRecord(node)) return false;
  return nodesOf(node['params']).some(
    (parameter) => parameter === name || parameter['left'] === name,
  );
}

function isParameter(reading: FileReading, node: unknown): boolean {
  const name = identifierName(node);
  if (name === undefined || !isRecord(node)) return false;
  const variable = visibleVariable(scopeOf(reading.context, node), name);
  return variable?.defs.some(isPlainParameter) === true;
}

function isParameterNamed(
  reading: FileReading,
  node: unknown,
  names: ReadonlySet<string>,
): boolean {
  const name = identifierName(node);
  return name !== undefined && names.has(name) && isParameter(reading, node);
}

export function aliasOf(reading: FileReading, node: unknown): NodeRecord | undefined {
  const seen = new Set<NodeRecord>();
  let target = bare(node);
  while (target?.['type'] === 'Identifier') {
    const constant = constantOf(reading, target);
    if (constant === undefined || seen.has(constant.declarator)) break;
    if (constant.declarator['id'] !== constant.name) break;
    seen.add(constant.declarator);
    target = bare(constant.declarator['init']);
  }
  return target;
}

const INDEX = Object.freeze(/^-?(?:0|[1-9]\d*)$/u);

export function isIndex(key: unknown): key is `${number}` {
  return typeof key === 'string' && INDEX.test(key);
}

export function indexKey(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'Identifier') return staticKey(target);
  const constant = constantOf(reading, target);
  if (constant === undefined || constant.declarator['id'] !== constant.name) return undefined;
  const key = staticKey(constant.declarator['init']);
  return isIndex(key) ? key : undefined;
}

export function argumentIndex(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'UnaryExpression' || target['operator'] !== '-') {
    return indexKey(reading, target);
  }
  const size = indexKey(reading, target['argument']);
  return size === undefined ? undefined : `-${size}`;
}

function arrayOf(reading: FileReading, node: unknown): NodeRecord | undefined {
  const target = aliasOf(reading, node);
  return target?.['type'] === 'ArrayExpression' ? target : undefined;
}

interface ArrayPart {
  readonly element: unknown;
  readonly length: number | undefined;
  readonly shape: ArrayShape | undefined;
}

interface ArrayShape {
  readonly parts: readonly ArrayPart[];
  readonly length: number | undefined;
}

function arrayShapeOf(
  reading: FileReading,
  array: NodeRecord,
  cache: Map<NodeRecord, ArrayShape | undefined>,
  active: Set<NodeRecord>,
): ArrayShape | undefined {
  if (cache.has(array)) return cache.get(array);
  if (active.has(array)) return undefined;
  active.add(array);
  const parts: ArrayPart[] = [];
  let length: number | undefined = 0;
  for (const element of listOf(array['elements'])) {
    if (!isRecord(element) || element['type'] !== 'SpreadElement') {
      parts.push({ element, length: 1, shape: undefined });
      if (length !== undefined) length += 1;
      continue;
    }
    const inner = arrayOf(reading, element['argument']);
    const shape = inner === undefined ? undefined : arrayShapeOf(reading, inner, cache, active);
    const partLength = shape?.length;
    parts.push({ element: element['argument'], length: partLength, shape });
    if (length !== undefined && partLength !== undefined) length += partLength;
    else length = undefined;
  }
  active.delete(array);
  const shape = { parts, length };
  cache.set(array, shape);
  return shape;
}

function elementAt(shape: ArrayShape, index: number): unknown {
  let offset = index;
  for (const part of shape.parts) {
    if (part.length === undefined || offset < part.length) {
      return part.shape === undefined ? part.element : elementAt(part.shape, offset);
    }
    offset -= part.length;
  }
  return undefined;
}

export interface Selected {
  readonly element: unknown;
}

export function elementOf(reading: FileReading, node: unknown, key: unknown): Selected | undefined {
  if (!isIndex(key)) return undefined;
  const array = arrayOf(reading, node);
  if (array === undefined) return undefined;
  const shape = arrayShapeOf(reading, array, new Map(), new Set());
  if (shape?.length === undefined) return undefined;
  const position = Number(key);
  const index = position < 0 ? shape.length + position : position;
  if (index < 0 || index >= shape.length) return undefined;
  return { element: elementAt(shape, index) };
}

export function arrayLengthOf(reading: FileReading, node: unknown): number | undefined {
  const array = arrayOf(reading, node);
  return array === undefined
    ? undefined
    : arrayShapeOf(reading, array, new Map(), new Set())?.length;
}

export function possibleArrayElementsOf(
  reading: FileReading,
  array: NodeRecord,
): readonly unknown[] {
  const elements: unknown[] = [];
  const seen = new Set<NodeRecord>();
  const visit = (current: NodeRecord): void => {
    if (seen.has(current)) return;
    seen.add(current);
    for (const element of listOf(current['elements'])) {
      if (isRecord(element) && element['type'] === 'SpreadElement') {
        const inner = arrayOf(reading, element['argument']);
        if (inner === undefined) elements.push(element['argument']);
        else visit(inner);
      } else {
        elements.push(element);
      }
    }
  };
  visit(array);
  return elements;
}

export function possibleArrayElementsAt(
  reading: FileReading,
  array: NodeRecord,
  index: number,
): readonly unknown[] {
  const shape = arrayShapeOf(reading, array, new Map(), new Set());
  if (shape === undefined) return possibleArrayElementsOf(reading, array);
  let offset = index;
  const candidates: unknown[] = [];
  for (let partIndex = 0; partIndex < shape.parts.length; partIndex += 1) {
    const part = shape.parts[partIndex];
    if (part === undefined) continue;
    if (part.length !== undefined) {
      if (offset < part.length) {
        return part.shape === undefined
          ? [part.element]
          : possibleArrayElementsAtShape(part.shape, offset);
      }
      offset -= part.length;
      continue;
    }
    if (part.shape === undefined) candidates.push(part.element);
    else
      for (const element of possibleArrayElementsAtShape(part.shape, offset))
        candidates.push(element);
    for (const later of shape.parts.slice(partIndex + 1)) {
      if (later.shape === undefined) candidates.push(later.element);
      else for (const element of allArrayElements(later.shape)) candidates.push(element);
    }
    return candidates;
  }
  return candidates;
}

function possibleArrayElementsAtShape(shape: ArrayShape, index: number): readonly unknown[] {
  let offset = index;
  const candidates: unknown[] = [];
  for (let partIndex = 0; partIndex < shape.parts.length; partIndex += 1) {
    const part = shape.parts[partIndex];
    if (part === undefined) continue;
    if (part.length !== undefined) {
      if (offset < part.length) {
        return part.shape === undefined
          ? [part.element]
          : possibleArrayElementsAtShape(part.shape, offset);
      }
      offset -= part.length;
      continue;
    }
    if (part.shape === undefined) candidates.push(part.element);
    else
      for (const element of possibleArrayElementsAtShape(part.shape, offset))
        candidates.push(element);
    for (const later of shape.parts.slice(partIndex + 1)) {
      if (later.shape === undefined) candidates.push(later.element);
      else for (const element of allArrayElements(later.shape)) candidates.push(element);
    }
    return candidates;
  }
  return candidates;
}

function allArrayElements(shape: ArrayShape, seen = new Set<ArrayShape>()): readonly unknown[] {
  if (seen.has(shape)) return [];
  seen.add(shape);
  const elements: unknown[] = [];
  for (const part of shape.parts) {
    if (part.shape === undefined) elements.push(part.element);
    else for (const element of allArrayElements(part.shape, seen)) elements.push(element);
  }
  return elements;
}

export function propertyOf(
  reading: FileReading,
  node: unknown,
  key: unknown,
): Selected | undefined {
  const object = aliasOf(reading, node);
  if (object?.['type'] !== 'ObjectExpression' || typeof key !== 'string') return undefined;
  for (const property of nodesOf(object['properties']).toReversed()) {
    const name = property['type'] === 'Property' ? keyName(property) : undefined;
    if (name === undefined) return undefined;
    if (name === key) return { element: property['value'] };
  }
  return undefined;
}

const URL_MODULES: ReadonlySet<string> = new Set(['node:url', 'url']);

const URL_CLASS = 'URL';

const URL_GLOBAL: ReadonlySet<string> = new Set([URL_CLASS]);

export function isURLClass(reading: FileReading, callee: unknown): boolean {
  const target = bare(callee);
  if (isGlobalNamed(reading, target, URL_GLOBAL)) return true;
  if (target?.['type'] !== 'MemberExpression') {
    const named = importOf(reading, target);
    return named?.imported === URL_CLASS && URL_MODULES.has(named.source);
  }
  const holder = importOf(reading, target['object']);
  if (holder === undefined || memberName(target) !== URL_CLASS) return false;
  return MODULE_HOLDERS.has(holder.imported) && URL_MODULES.has(holder.source);
}

interface Origin {
  readonly root: NodeRecord;
  readonly member: string | undefined;
}

function memberOrigin(reading: FileReading, object: unknown, member: string): Origin | undefined {
  const root = aliasOf(reading, object);
  return root === undefined ? undefined : { root, member };
}

function isBoundBy(property: NodeRecord, name: NodeRecord): boolean {
  const value = property['value'];
  return value === name || (isRecord(value) && value['left'] === name);
}

function originOf(reading: FileReading, node: NodeRecord): Origin | undefined {
  const target = aliasOf(reading, node);
  if (target === undefined) return undefined;
  if (target['type'] === 'MemberExpression') {
    return memberOrigin(reading, target['object'], memberName(target) ?? '');
  }
  const constant = target['type'] === 'Identifier' ? constantOf(reading, target) : undefined;
  if (constant !== undefined) {
    const { declarator, name } = constant;
    const property = patternProperty(declarator['id'], name);
    if (property !== undefined && isBoundBy(property, name)) {
      return memberOrigin(reading, declarator['init'], keyName(property) ?? '');
    }
  }
  return { root: target, member: undefined };
}

function isRequest(reading: FileReading, node: NodeRecord): boolean {
  const origin = originOf(reading, node);
  if (origin === undefined) return false;
  const { root, member } = origin;
  if (member === undefined) return isParameterNamed(reading, root, REQUEST_NAMES);
  return REQUEST_NAMES.has(member) && isParameter(reading, root);
}

function isProcess(reading: FileReading, node: NodeRecord): boolean {
  const target = aliasOf(reading, node);
  if (target === undefined) return false;
  if (reading.processGlobals.has(target)) return true;
  const entry = importOf(reading, target);
  return (
    entry !== undefined && PROCESS_MODULES.has(entry.source) && MODULE_HOLDERS.has(entry.imported)
  );
}

export function isSourcePart(reading: FileReading, object: unknown, part: string): boolean {
  const holder = bare(object);
  if (holder === undefined) return false;
  if (part === ARGUMENT_VECTOR) return isProcess(reading, holder);
  if (REQUEST_PARTS.has(part) && isRequest(reading, holder)) return true;
  return EVENT_PARTS.has(part) && isParameterNamed(reading, aliasOf(reading, holder), EVENT_NAMES);
}

export function isRequestPart(
  reading: FileReading,
  object: unknown,
  holder: string,
  part: string,
): boolean {
  if (!REQUEST_NAMES.has(holder) || !REQUEST_PARTS.has(part)) return false;
  return isParameter(reading, aliasOf(reading, object));
}

function isImportedVector(reading: FileReading, node: NodeRecord): boolean {
  const entry = importOf(reading, node);
  return entry?.imported === ARGUMENT_VECTOR && PROCESS_MODULES.has(entry.source);
}

export function userSourceOf(reading: FileReading, node: NodeRecord): string | undefined {
  if (node['type'] !== 'MemberExpression') {
    return isImportedVector(reading, node) ? identifierName(node) : undefined;
  }
  const part = memberName(node);
  return part !== undefined && isSourcePart(reading, node['object'], part)
    ? textOf(reading, node)
    : undefined;
}

function isTakenFromProcess(reading: FileReading, { declarator, name }: Constant): boolean {
  const property = patternProperty(declarator['id'], name);
  if (property === undefined || keyName(property) !== ARGUMENT_VECTOR) return false;
  return isBoundBy(property, name) && isSourcePart(reading, declarator['init'], ARGUMENT_VECTOR);
}

function isVectorName(reading: FileReading, node: NodeRecord, seen: Set<NodeRecord>): boolean {
  if (isImportedVector(reading, node)) return true;
  const constant = node['type'] === 'Identifier' ? constantOf(reading, node) : undefined;
  if (constant === undefined || seen.has(constant.declarator)) return false;
  seen.add(constant.declarator);
  const { declarator, name } = constant;
  return declarator['id'] === name
    ? isArgumentVector(reading, declarator['init'], seen)
    : isTakenFromProcess(reading, constant);
}

export function isArgumentVector(
  reading: FileReading,
  node: unknown,
  seen = new Set<NodeRecord>(),
): boolean {
  const target = bare(node);
  if (target === undefined) return false;
  if (target['type'] !== 'MemberExpression') return isVectorName(reading, target, seen);
  return (
    memberName(target) === ARGUMENT_VECTOR &&
    isSourcePart(reading, target['object'], ARGUMENT_VECTOR)
  );
}
