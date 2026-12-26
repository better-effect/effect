import {
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isPropertyAccessExpression,
  isQualifiedName,
  isStringLiteral,
  isTypeReferenceNode,
} from 'typescript';
import type { Expression, ImportClause, SourceFile, Statement, TypeNode } from 'typescript';
import { unwrap } from './importers-modules.ts';

type EffectBindingKind = 'root' | 'module' | 'member';

type EffectImports = ReadonlyMap<string, EffectBindingKind>;

type EffectImport = readonly [string, EffectBindingKind];

const ROOT_SOURCE = 'effect';

const MODULE_SOURCE = 'effect/Effect';

const MODULE_NAME = 'Effect';

function namedImportsOf(clause: ImportClause, source: string): readonly EffectImport[] {
  const bindings = clause.namedBindings;
  if (bindings === undefined) return [];
  if (!isNamedImports(bindings)) {
    return [[bindings.name.text, source === ROOT_SOURCE ? 'root' : 'module']];
  }
  if (source === MODULE_SOURCE) {
    return bindings.elements.map((element) => [element.name.text, 'member']);
  }
  return bindings.elements
    .filter((element) => (element.propertyName ?? element.name).text === MODULE_NAME)
    .map((element) => [element.name.text, 'module']);
}

function importsOfStatement(statement: Statement): readonly EffectImport[] {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) return [];
  const source = statement.moduleSpecifier.text;
  const clause = statement.importClause;
  if (clause === undefined || (source !== ROOT_SOURCE && source !== MODULE_SOURCE)) return [];
  const named = namedImportsOf(clause, source);
  if (clause.name === undefined) return named;
  return [[clause.name.text, source === ROOT_SOURCE ? 'root' : 'module'], ...named];
}

export function effectImportsOf(source: SourceFile): EffectImports {
  return new Map(source.statements.flatMap(importsOfStatement));
}

export function isEffectType(type: TypeNode, imports: EffectImports): boolean {
  if (!isTypeReferenceNode(type) || !isQualifiedName(type.typeName)) return false;
  const { left, right } = type.typeName;
  return right.text === MODULE_NAME && isIdentifier(left) && imports.get(left.text) === 'module';
}

function isEffectModule(node: Expression, imports: EffectImports): boolean {
  if (isIdentifier(node)) return imports.get(node.text) === 'module';
  return (
    isPropertyAccessExpression(node) &&
    node.name.text === MODULE_NAME &&
    isIdentifier(node.expression) &&
    imports.get(node.expression.text) === 'root'
  );
}

export function isEffectCall(node: Expression, imports: EffectImports): boolean {
  const value = unwrap(node);
  if (!isCallExpression(value)) return false;
  const callee = value.expression;
  if (isIdentifier(callee)) return imports.get(callee.text) === 'member';
  return isPropertyAccessExpression(callee) && isEffectModule(callee.expression, imports);
}
