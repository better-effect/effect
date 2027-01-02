import path from 'node:path';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { TRANSPARENT_WRAPPERS } from './module-state-syntax.ts';
import { bindingsOf } from './scope-bindings.ts';
import type { Binding, BindingDefinition } from './scope-bindings.ts';

export interface SourceModule {
  readonly file: string;
  readonly program: unknown;
  readonly scopeManager: unknown;
}

export interface ModuleFunction {
  readonly name: UnknownRecord;
  readonly node: UnknownRecord;
}

export type NameAliases = ReadonlyMap<string, string>;

export const MODULE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['@better-effect/core', '@better-effect/kernel'],
  ['packages/kernel/src/result.ts', '@better-effect/kernel'],
]);

const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  ...TRANSPARENT_WRAPPERS,
  'TSInstantiationExpression',
  'TSNonNullExpression',
]);

const TYPE_DECLARATIONS: ReadonlySet<string> = new Set([
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
]);

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);

const SKIPPED_KEYS: ReadonlySet<string> = new Set([
  'parent',
  'loc',
  'range',
  'start',
  'end',
  'raw',
  'tokens',
  'comments',
  'shorthand',
  'typeAnnotation',
  'returnType',
  'typeParameters',
  'typeArguments',
  'superTypeArguments',
  'superTypeParameters',
  'implements',
]);

const NAME_KEYS: ReadonlySet<string> = new Set(['key', 'property']);

interface Reader {
  readonly file: string;
  readonly exported: ReadonlyMap<string, string>;
  readonly aliases: NameAliases;
  readonly self: ModuleFunction;
  readonly bindings: ReadonlyMap<unknown, Binding | null>;
  readonly locals: Map<Binding, number>;
}

function typeOf(node: UnknownRecord): string {
  return typeof node['type'] === 'string' ? node['type'] : '';
}

export function unwrapped(value: unknown): unknown {
  let current = value;
  while (isRecord(current) && ERASED_WRAPPERS.has(typeOf(current))) current = current['expression'];
  return current;
}

function spanOf(node: unknown): readonly [number, number] {
  const range = isRecord(node) ? node['range'] : undefined;
  const [start, end] = isArray(range) ? range : [];
  return typeof start === 'number' && typeof end === 'number' ? [start, end] : [-1, -1];
}

function isWithin(inner: unknown, outer: unknown): boolean {
  const [start, end] = spanOf(inner);
  const [outerStart, outerEnd] = spanOf(outer);
  return start >= outerStart && end <= outerEnd;
}

function isKept(item: unknown): boolean {
  return !isRecord(item) || !TYPE_DECLARATIONS.has(typeOf(item));
}

function statementsOf(block: UnknownRecord): readonly unknown[] {
  return isArray(block['body']) ? block['body'].filter(isKept) : [];
}

export function resultOf(node: UnknownRecord): unknown {
  const body = node['body'];
  if (!isRecord(body) || typeOf(body) !== 'BlockStatement') return unwrapped(body);
  const statements = statementsOf(body);
  const [only] = statements;
  if (statements.length !== 1 || !isRecord(only) || typeOf(only) !== 'ReturnStatement') return body;
  const returned = unwrapped(only['argument']);
  return isRecord(returned) ? returned : body;
}

export function tokensOf(node: UnknownRecord, program: unknown): number {
  const tokens = isRecord(program) ? program['tokens'] : undefined;
  const result = resultOf(node);
  return isArray(tokens) ? tokens.filter((token) => isWithin(token, result)).length : 0;
}

function nameOf(node: unknown): string {
  if (!isRecord(node)) return '';
  if (typeof node['name'] === 'string') return node['name'];
  return typeof node['value'] === 'string' ? node['value'] : '';
}

function moduleOf(specifier: string, file: string): string {
  const found = specifier.startsWith('.')
    ? path.posix.join(path.posix.dirname(file), specifier)
    : specifier;
  return MODULE_ALIASES.get(found) ?? found;
}

function importedNameOf({ node, parent }: BindingDefinition, file: string): string | undefined {
  const source = isRecord(parent) ? nameOf(parent['source']) : '';
  if (source === '' || !isRecord(node)) return undefined;
  const from = moduleOf(source, file);
  switch (typeOf(node)) {
    case 'ImportSpecifier':
      return `${from}#${nameOf(node['imported'])}`;
    case 'ImportDefaultSpecifier':
      return `${from}#default`;
    default:
      return `${from}#*`;
  }
}

export function localName(
  file: string,
  name: string,
  exported: ReadonlyMap<string, string>,
): string {
  const shared = MODULE_ALIASES.get(file);
  return shared !== undefined && exported.get(name) === name
    ? `module:${shared}#${name}`
    : `declared:${file}#${name}`;
}

function isRuntimeDefinition({ type, node, parent }: BindingDefinition): boolean {
  if (type === 'Type' || (isRecord(node) && TYPE_DECLARATIONS.has(typeOf(node)))) return false;
  if (type !== 'ImportBinding') return true;
  return (
    !(isRecord(node) && node['importKind'] === 'type') &&
    !(isRecord(parent) && parent['importKind'] === 'type')
  );
}

function outerName(binding: Binding, { file, exported, aliases }: Reader): string {
  const definition = binding.defs.find(isRuntimeDefinition);
  if (definition === undefined) return `global:${binding.name}`;
  const imported =
    definition.type === 'ImportBinding' ? importedNameOf(definition, file) : undefined;
  if (imported !== undefined) return aliases.get(imported) ?? `module:${imported}`;
  return localName(file, binding.name, exported);
}

function identifierShape(node: UnknownRecord, reader: Reader): string {
  const binding = reader.bindings.get(node);
  if (binding === undefined) return `name:${nameOf(node)}`;
  if (binding === null) return `global:${nameOf(node)}`;
  const { name, node: self } = reader.self;
  if ([name, self['id']].some((own) => binding.identifiers.includes(own))) return 'self';
  if (!binding.identifiers.some((identifier) => isWithin(identifier, reader.self.node))) {
    return outerName(binding, reader);
  }
  const number = reader.locals.get(binding) ?? reader.locals.size;
  reader.locals.set(binding, number);
  return `local:${String(number)}`;
}

function literalShape(node: UnknownRecord): string {
  const { regex, bigint } = node;
  if (isRecord(regex)) return `regex:${String(regex['pattern'])}/${String(regex['flags'])}`;
  if (typeof bigint === 'string') return `bigint:${bigint}`;
  if (typeof node['value'] === 'number') return `number:${String(node['value'])}`;
  return `literal:${JSON.stringify(node['value'])}`;
}

function templateShape({ value }: UnknownRecord): string {
  return `text:${JSON.stringify(isRecord(value) ? value['cooked'] : null)}`;
}

function runtimeParams(node: UnknownRecord): readonly unknown[] {
  const params = isArray(node['params']) ? node['params'] : [];
  const [first] = params;
  const isReceiver = isRecord(first) && typeOf(first) === 'Identifier' && nameOf(first) === 'this';
  return isReceiver ? params.slice(1) : params;
}

function functionText(node: UnknownRecord, kind: string, reader: Reader): string {
  const mode = `${node['async'] === true ? 'async ' : ''}${node['generator'] === true ? '*' : ''}`;
  const params = shapeOf(runtimeParams(node), reader);
  return `${mode}${kind}(${params})=>${shapeOf(resultOf(node), reader)}`;
}

function nestedFunctionShape(node: UnknownRecord, reader: Reader): string {
  const name = isRecord(node['id']) ? shapeOf(node['id'], reader) : '';
  return functionText(node, `${typeOf(node)} ${name}`, reader);
}

function fieldShape(node: UnknownRecord, key: string, reader: Reader): string {
  const value = node[key];
  const isMemberName =
    NAME_KEYS.has(key) &&
    node['computed'] !== true &&
    isRecord(value) &&
    typeOf(value) === 'Identifier';
  return isMemberName ? `name:${nameOf(value)}` : shapeOf(value, reader);
}

function isWritten(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

function recordShape(node: UnknownRecord, reader: Reader): string {
  const fields = Object.keys(node)
    .filter((key) => key !== 'type' && !SKIPPED_KEYS.has(key) && isWritten(node[key]))
    .toSorted()
    .map((key) => `${key}=${fieldShape(node, key, reader)}`);
  return `${typeOf(node)}{${fields.join(';')}}`;
}

function listShape(list: readonly unknown[], reader: Reader): string {
  const items = list.filter(isKept).map((item) => shapeOf(item, reader));
  return `[${items.join(',')}]`;
}

function nodeShape(node: UnknownRecord, reader: Reader): string {
  if (FUNCTION_TYPES.has(typeOf(node))) return nestedFunctionShape(node, reader);
  switch (typeOf(node)) {
    case 'Identifier':
      return identifierShape(node, reader);
    case 'Literal':
      return literalShape(node);
    case 'TemplateElement':
      return templateShape(node);
    default:
      return recordShape(node, reader);
  }
}

function shapeOf(value: unknown, reader: Reader): string {
  if (isArray(value)) return listShape(value, reader);
  const node = unwrapped(value);
  return isRecord(node) ? nodeShape(node, reader) : JSON.stringify(node);
}

function isFunctionRecord(value: unknown): value is UnknownRecord {
  return isRecord(value) && FUNCTION_TYPES.has(typeOf(value)) && isRecord(value['body']);
}

function constantFunction(declarator: unknown): readonly ModuleFunction[] {
  if (!isRecord(declarator)) return [];
  const name = declarator['id'];
  const node = unwrapped(declarator['init']);
  if (!isRecord(name) || typeOf(name) !== 'Identifier') return [];
  return isFunctionRecord(node) ? [{ name, node }] : [];
}

function constantFunctions(statement: UnknownRecord): readonly ModuleFunction[] {
  if (typeOf(statement) !== 'VariableDeclaration' || statement['kind'] !== 'const') return [];
  const declarators = statement['declarations'];
  return isArray(declarators) ? declarators.flatMap(constantFunction) : [];
}

function declaredFunctions(statement: unknown): readonly ModuleFunction[] {
  if (!isRecord(statement)) return [];
  if (typeOf(statement).startsWith('Export')) return declaredFunctions(statement['declaration']);
  if (typeOf(statement) !== 'FunctionDeclaration') return constantFunctions(statement);
  const { id } = statement;
  return isRecord(id) && isFunctionRecord(statement) ? [{ name: id, node: statement }] : [];
}

export function moduleFunctions(program: unknown): readonly ModuleFunction[] {
  const body = isRecord(program) ? program['body'] : undefined;
  return isArray(body) ? body.flatMap(declaredFunctions) : [];
}

function boundNames(pattern: unknown): readonly string[] {
  if (!isRecord(pattern)) return [];
  switch (typeOf(pattern)) {
    case 'Identifier':
      return [nameOf(pattern)];
    case 'ObjectPattern':
      return isArray(pattern['properties']) ? pattern['properties'].flatMap(boundNames) : [];
    case 'ArrayPattern':
      return isArray(pattern['elements']) ? pattern['elements'].flatMap(boundNames) : [];
    case 'Property':
      return boundNames(pattern['value']);
    case 'RestElement':
      return boundNames(pattern['argument']);
    case 'AssignmentPattern':
      return boundNames(pattern['left']);
    default:
      return [];
  }
}

function declaredNames(declaration: unknown): readonly string[] {
  if (!isRecord(declaration) || TYPE_DECLARATIONS.has(typeOf(declaration))) return [];
  const declarators = declaration['declarations'];
  const declared = isArray(declarators) ? declarators : [declaration];
  return declared.flatMap((item) => (isRecord(item) ? boundNames(item['id']) : []));
}

function defaultValueExport(declaration: unknown): readonly (readonly [string, string])[] {
  if (!isRecord(declaration)) return [];
  const kind = typeOf(declaration);
  if (kind !== 'FunctionDeclaration' && kind !== 'ClassDeclaration') return [];
  const name = nameOf(declaration['id']);
  return name === '' ? [] : [['default', name]];
}

function valueExportsOf(statement: unknown): readonly (readonly [string, string])[] {
  if (!isRecord(statement)) return [];
  if (typeOf(statement) === 'ExportDefaultDeclaration') {
    return defaultValueExport(statement['declaration']);
  }
  if (typeOf(statement) !== 'ExportNamedDeclaration') return [];
  const { declaration, specifiers, source, exportKind } = statement;
  if (exportKind === 'type') return [];
  if (isRecord(declaration)) return declaredNames(declaration).map((name) => [name, name]);
  if (isRecord(source) || !isArray(specifiers)) return [];
  return specifiers
    .filter(isRecord)
    .filter((specifier) => specifier['exportKind'] !== 'type')
    .map((specifier) => [nameOf(specifier['exported']), nameOf(specifier['local'])]);
}

export function moduleExports(program: unknown): ReadonlyMap<string, string> {
  const body = isRecord(program) ? program['body'] : undefined;
  return new Map(isArray(body) ? body.flatMap(valueExportsOf) : []);
}

export function shapeReader(
  { file, program, scopeManager }: SourceModule,
  aliases: NameAliases,
): (found: ModuleFunction) => string {
  const bindings = bindingsOf(scopeManager);
  const exported = moduleExports(program);
  return (self) =>
    functionText(self.node, '', { file, exported, aliases, self, bindings, locals: new Map() });
}

export function isTypeGuard(node: UnknownRecord): boolean {
  const returned = node['returnType'];
  const type = isRecord(returned) ? returned['typeAnnotation'] : undefined;
  return isRecord(type) && typeOf(type) === 'TSTypePredicate';
}

export function takesUnknown(node: UnknownRecord): boolean {
  const [first] = runtimeParams(node);
  const param = isRecord(first) && typeOf(first) === 'AssignmentPattern' ? first['left'] : first;
  const written = isRecord(param) ? param['typeAnnotation'] : undefined;
  const type = isRecord(written) ? written['typeAnnotation'] : undefined;
  return !isRecord(type) || typeOf(type) === 'TSUnknownKeyword';
}
