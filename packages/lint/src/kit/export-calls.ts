import type { Context, Node } from '@oxlint/plugins';
import { identifierName, isRecord, nameOrValueOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { visibleVariable } from './node-guards.ts';
import type { ScopeVariable } from './core-callee.ts';
import { importsModule } from './edges.ts';
import { keyName } from './failure-provenance.ts';
import { importDeclarations, scopeOf } from './imports.ts';
import { propertyKeyName } from './options.ts';
import { ERASED_WRAPPERS } from './platform-globals.ts';
import { listOf } from './node-guards.ts';

export const BORDER_EXPORT_SOURCES: readonly string[] = Object.freeze([
  '@better-effect/core',
  '@better-effect/kernel',
]);

export interface ExportOrigin {
  readonly name: string;
  readonly modules: readonly string[];
  readonly followsRuntimeValue?: boolean;
}

type Meaning = 'export' | 'module';

interface FileReading {
  readonly context: Context;
  readonly followsRuntimeValue: boolean;
  readonly exportName: string;
  readonly imports: ReadonlyMap<string, Meaning>;
}

type OpenVariables = ReadonlySet<ScopeVariable>;

function importMeaning(specifier: NodeRecord, exportName: string): Meaning | undefined {
  if (specifier['type'] === 'ImportNamespaceSpecifier') return 'module';
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type') {
    return undefined;
  }
  return nameOrValueOf(specifier['imported']) === exportName ? 'export' : undefined;
}

function bindingsOf(
  declaration: NodeRecord,
  exportName: string,
): readonly (readonly [string, Meaning])[] {
  const specifiers = declaration['specifiers'];
  if (!Array.isArray(specifiers)) return [];
  return listOf(specifiers)
    .filter(isRecord)
    .flatMap((specifier) => {
      const local = nameOrValueOf(specifier['local']);
      const meaning = importMeaning(specifier, exportName);
      return local === undefined || meaning === undefined ? [] : [[local, meaning] as const];
    });
}

function exportImports(
  program: Node,
  exportName: string,
  exportsName: (source: string) => boolean,
): ReadonlyMap<string, Meaning> {
  const declarations = importDeclarations(program).filter((declaration) => {
    const source = nameOrValueOf(declaration['source']);
    return declaration['importKind'] !== 'type' && source !== undefined && exportsName(source);
  });
  return new Map(declarations.flatMap((declaration) => bindingsOf(declaration, exportName)));
}

function boundName(value: unknown): string | undefined {
  if (isRecord(value) && value['type'] === 'AssignmentPattern')
    return identifierName(value['left']);
  return identifierName(value);
}

function isLookedThrough(file: FileReading, type: string): boolean {
  if (type === 'ChainExpression' || type === 'ParenthesizedExpression') {
    return file.followsRuntimeValue;
  }
  return type === 'TSInstantiationExpression' || ERASED_WRAPPERS.has(type);
}

function passedOn(type: string, expression: NodeRecord): unknown {
  if (type === 'SequenceExpression') return listOf(expression['expressions']).at(-1);
  if (type === 'AwaitExpression') return expression['argument'];
  const assigns = type === 'AssignmentExpression' && expression['operator'] === '=';
  return assigns ? expression['right'] : undefined;
}

function innerExpression(file: FileReading, expression: NodeRecord): unknown {
  const type = String(expression['type']);
  const passed = file.followsRuntimeValue ? passedOn(type, expression) : undefined;
  if (passed !== undefined) return passed;
  return isLookedThrough(file, type) ? expression['expression'] : undefined;
}

function suppliedValue(file: FileReading, expression: unknown): unknown {
  if (!isRecord(expression)) return expression;
  const inner = innerExpression(file, expression);
  return inner === undefined ? expression : suppliedValue(file, inner);
}

function staticKey(
  file: FileReading,
  holder: NodeRecord,
  key: unknown,
  writtenName: (holder: NodeRecord) => string | undefined,
): string | undefined {
  if (file.followsRuntimeValue && holder['computed'] === true) {
    return stringTextOf(suppliedValue(file, key));
  }
  return writtenName(holder);
}

function takesExport(file: FileReading, pattern: NodeRecord, name: string): boolean {
  const properties = pattern['properties'];
  if (pattern['type'] !== 'ObjectPattern' || !Array.isArray(properties)) return false;
  return listOf(properties)
    .filter(isRecord)
    .some(
      (property) =>
        staticKey(file, property, property['key'], propertyKeyName) === file.exportName &&
        boundName(property['value']) === name,
    );
}

function constantMeaning(
  file: FileReading,
  definition: NodeRecord,
  name: string,
  open: OpenVariables,
): Meaning | undefined {
  const { parent, node } = definition;
  if (!isRecord(parent) || parent['kind'] !== 'const' || !isRecord(node)) return undefined;
  const target = node['id'];
  if (!isRecord(target)) return undefined;
  const meaning = meaningOf(file, node['init'], open);
  if (target['type'] === 'Identifier') return meaning;
  return meaning === 'module' && takesExport(file, target, name) ? 'export' : undefined;
}

function nameMeaning(
  file: FileReading,
  identifier: NodeRecord,
  open: OpenVariables,
): Meaning | undefined {
  const name = String(identifier['name']);
  const variable = visibleVariable(scopeOf(file.context, identifier), name);
  if (variable === undefined || open.has(variable)) return undefined;
  const definition = listOf(variable.defs)
    .filter(isRecord)
    .find((candidate) => candidate['type'] === 'ImportBinding' || candidate['type'] === 'Variable');
  if (definition === undefined) return undefined;
  if (definition['type'] === 'ImportBinding') return file.imports.get(name);
  return constantMeaning(file, definition, name, new Set([...open, variable]));
}

function meaningOf(
  file: FileReading,
  expression: unknown,
  open: OpenVariables,
): Meaning | undefined {
  const value = suppliedValue(file, expression);
  if (!isRecord(value)) return undefined;
  if (value['type'] === 'Identifier') return nameMeaning(file, value, open);
  if (value['type'] !== 'MemberExpression') return undefined;
  if (staticKey(file, value, value['property'], keyName) !== file.exportName) return undefined;
  return meaningOf(file, value['object'], open) === 'module' ? 'export' : undefined;
}

export function exportSourceTest(
  context: Context,
  modules: readonly string[],
): (source: string) => boolean {
  return (source) =>
    BORDER_EXPORT_SOURCES.includes(source) ||
    importsModule(context.filename, context.cwd, source, modules);
}

export function exportCallees(
  context: Context,
  program: Node,
  origin: ExportOrigin,
): (callee: unknown) => boolean {
  const imports = exportImports(program, origin.name, exportSourceTest(context, origin.modules));
  const followsRuntimeValue = origin.followsRuntimeValue === true;
  const file: FileReading = { context, followsRuntimeValue, exportName: origin.name, imports };
  return (callee) => meaningOf(file, callee, new Set()) === 'export';
}
