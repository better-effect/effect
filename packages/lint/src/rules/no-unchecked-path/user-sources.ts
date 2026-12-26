import type { Context, Node } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, nodesOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames, resolvesToImport, scopeOf } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { visibleVariable } from '../../kit/node-guards.ts';
import { globalRoots } from '../../kit/platform-globals.ts';

export interface FileReading {
  readonly context: Context;
  readonly imports: ReadonlyMap<string, ImportedName>;
  readonly processGlobals: ReadonlySet<NodeRecord>;
}

const PROCESS_GLOBAL: ReadonlySet<string> = new Set(['process']);

const PROCESS_MODULES: ReadonlySet<string> = new Set(['node:process', 'process']);

const MODULE_HOLDERS: ReadonlySet<string> = new Set(['default', '*']);

const REQUEST_NAMES: ReadonlySet<string> = new Set(['req', 'request']);

const EVENT_NAMES: ReadonlySet<string> = new Set(['event']);

const ARGUMENT_VECTOR = 'argv';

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

export function importOf(reading: FileReading, node: unknown): ImportedName | undefined {
  const name = identifierName(node);
  if (name === undefined || !isRecord(node)) return undefined;
  const entry = reading.imports.get(name);
  return entry !== undefined && resolvesToImport(scopeOf(reading.context, node), name)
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

export function memberName(member: NodeRecord): string | undefined {
  const property = member['property'];
  return member['computed'] === true ? stringTextOf(property) : identifierName(property);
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

function isRequest(reading: FileReading, node: NodeRecord): boolean {
  if (node['type'] !== 'MemberExpression') return isParameterNamed(reading, node, REQUEST_NAMES);
  const name = memberName(node);
  return (
    name !== undefined && REQUEST_NAMES.has(name) && isParameter(reading, unwrapped(node['object']))
  );
}

function isProcess(reading: FileReading, node: NodeRecord): boolean {
  if (reading.processGlobals.has(node)) return true;
  const entry = importOf(reading, node);
  return (
    entry !== undefined && PROCESS_MODULES.has(entry.source) && MODULE_HOLDERS.has(entry.imported)
  );
}

export function isSourcePart(reading: FileReading, object: unknown, part: string): boolean {
  const holder = unwrapped(object);
  if (holder === undefined) return false;
  if (part === ARGUMENT_VECTOR) return isProcess(reading, holder);
  if (REQUEST_PARTS.has(part) && isRequest(reading, holder)) return true;
  return EVENT_PARTS.has(part) && isParameterNamed(reading, holder, EVENT_NAMES);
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

export function isArgumentVector(reading: FileReading, node: unknown): boolean {
  const target = unwrapped(node);
  if (target === undefined) return false;
  if (target['type'] !== 'MemberExpression') return isImportedVector(reading, target);
  return (
    memberName(target) === ARGUMENT_VECTOR &&
    isSourcePart(reading, target['object'], ARGUMENT_VECTOR)
  );
}
