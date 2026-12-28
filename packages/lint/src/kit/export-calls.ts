import type { Context, Node } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord, nameOrValueOf, nodesOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import type { ScopeVariable } from './core-callee.ts';
import { importsModule } from './edges.ts';
import { keyName } from './failure-provenance.ts';
import { importDeclarations, scopeOf } from './imports.ts';
import { listOf, visibleVariable } from './node-guards.ts';
import { propertyKeyName } from './options.ts';
import { ERASED_WRAPPERS } from './platform-globals.ts';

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
type RuntimeValue = Meaning | 'truthy' | 'falsy' | 'nullish';

interface FileReading {
  readonly context: Context;
  readonly followsRuntimeValue: boolean;
  readonly exportName: string;
  readonly imports: ReadonlyMap<string, Meaning>;
  readonly namespaces: ReadonlySet<string>;
  readonly constants: Map<ScopeVariable, Meaning | undefined>;
}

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

function namespaceExports(
  program: Node,
  exportsName: (source: string) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of nodesOf(asRecord(program)['body'])) {
    if (statement['type'] !== 'ExportAllDeclaration' || statement['exportKind'] === 'type') {
      continue;
    }
    const name = nameOrValueOf(statement['exported']);
    const source = nameOrValueOf(statement['source']);
    if (name !== undefined && source !== undefined && exportsName(source)) names.add(name);
  }
  return names;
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

function runtimeOperand(expression: NodeRecord, type: string): unknown {
  if (type === 'SequenceExpression') return listOf(expression['expressions']).at(-1);
  if (type === 'AwaitExpression') return expression['argument'];
  if (type === 'AssignmentExpression' && expression['operator'] === '=') return expression['right'];
  return undefined;
}

function innerExpression(file: FileReading, expression: NodeRecord): unknown {
  const type = String(expression['type']);
  const operand = file.followsRuntimeValue ? runtimeOperand(expression, type) : undefined;
  if (operand !== undefined) return operand;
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
): Meaning | undefined {
  const { parent, node } = definition;
  if (!isRecord(parent) || parent['kind'] !== 'const' || !isRecord(node)) return undefined;
  const target = node['id'];
  if (!isRecord(target)) return undefined;
  const meaning = meaningOf(file, node['init']);
  if (target['type'] === 'Identifier') return asMeaning(meaning);
  if (meaning !== 'module') return undefined;
  return takesExport(file, target, name) ? 'export' : undefined;
}

function asMeaning(value: RuntimeValue | undefined): Meaning | undefined {
  return value === 'module' || value === 'export' ? value : undefined;
}

function unboundMeaning(file: FileReading, name: string): RuntimeValue | undefined {
  if (!file.followsRuntimeValue) return undefined;
  if (file.namespaces.has(name)) return 'module';
  return name === 'undefined' ? 'nullish' : undefined;
}

function nameMeaning(file: FileReading, identifier: NodeRecord): RuntimeValue | undefined {
  const name = String(identifier['name']);
  const variable = visibleVariable(scopeOf(file.context, identifier), name);
  if (variable === undefined || variable.defs.length === 0) {
    return unboundMeaning(file, name);
  }
  if (file.constants.has(variable)) return file.constants.get(variable);
  const definition = listOf(variable.defs)
    .filter(isRecord)
    .find((candidate) => candidate['type'] === 'ImportBinding' || candidate['type'] === 'Variable');
  if (definition === undefined) return undefined;
  if (definition['type'] === 'ImportBinding') return file.imports.get(name);
  file.constants.set(variable, undefined);
  const meaning = constantMeaning(file, definition, name);
  file.constants.set(variable, meaning);
  return meaning;
}

function takesRight(operator: unknown, left: RuntimeValue): boolean {
  if (operator === '??') return left === 'nullish';
  const falsy = left === 'falsy' || left === 'nullish';
  return operator === '||' ? falsy : !falsy;
}

function logicalMeaning(file: FileReading, expression: NodeRecord): RuntimeValue | undefined {
  const left = meaningOf(file, expression['left']);
  if (left === undefined || !takesRight(expression['operator'], left)) return left;
  return meaningOf(file, expression['right']);
}

function conditionalMeaning(file: FileReading, expression: NodeRecord): RuntimeValue | undefined {
  const test = suppliedValue(file, expression['test']);
  if (isRecord(test) && test['type'] === 'Literal') {
    if (test['value'] === true) return meaningOf(file, expression['consequent']);
    if (test['value'] === false) return meaningOf(file, expression['alternate']);
  }
  const consequent = meaningOf(file, expression['consequent']);
  return consequent === meaningOf(file, expression['alternate']) ? consequent : undefined;
}

function runtimeMeaning(file: FileReading, value: NodeRecord): RuntimeValue | undefined {
  if (value['type'] === 'LogicalExpression') return logicalMeaning(file, value);
  if (value['type'] === 'ConditionalExpression') return conditionalMeaning(file, value);
  if (value['type'] !== 'Literal') return undefined;
  if (value['value'] === null) return 'nullish';
  const truthy = Boolean(value['value']);
  return truthy ? 'truthy' : 'falsy';
}

function meaningOf(file: FileReading, expression: unknown): RuntimeValue | undefined {
  const value = suppliedValue(file, expression);
  if (!isRecord(value)) return undefined;
  if (value['type'] === 'Identifier') return nameMeaning(file, value);
  if (value['type'] !== 'MemberExpression') {
    return file.followsRuntimeValue ? runtimeMeaning(file, value) : undefined;
  }
  if (staticKey(file, value, value['property'], keyName) !== file.exportName) return undefined;
  return meaningOf(file, value['object']) === 'module' ? 'export' : undefined;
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
  const exportsName = exportSourceTest(context, origin.modules);
  const followsRuntimeValue = origin.followsRuntimeValue === true;
  const file: FileReading = {
    context,
    followsRuntimeValue,
    exportName: origin.name,
    imports: exportImports(program, origin.name, exportsName),
    namespaces: followsRuntimeValue ? namespaceExports(program, exportsName) : new Set<string>(),
    constants: new Map(),
  };
  return (callee) => meaningOf(file, callee) === 'export';
}
