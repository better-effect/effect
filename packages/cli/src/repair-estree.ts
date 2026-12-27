import {
  SyntaxKind,
  createCompilerHost,
  createProgram,
  isArrayLiteralExpression,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isComputedPropertyName,
  isConditionalTypeNode,
  isConstructorTypeNode,
  isElementAccessExpression,
  isFunctionTypeNode,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isNamedImports,
  isNamespaceImport,
  isNumericLiteral,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isParenthesizedTypeNode,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertySignature,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isStringLiteral,
  isTypeLiteralNode,
  isUnionTypeNode,
} from 'typescript';
import type {
  CallExpression,
  CompilerHost,
  CompilerOptions,
  ElementAccessExpression,
  Expression,
  NamedImportBindings,
  Node,
  ObjectLiteralElementLike,
  PropertyAccessExpression,
  PropertyName,
  PropertySignature,
  SourceFile,
  Statement,
  TypeChecker,
} from 'typescript';
import { isRecordOrArray } from '@better-effect/kernel/guards';
import type { CoreCallee, NodeRecord, TextOf } from '@better-effect/lint';

export interface EstreeView {
  readonly node: NodeRecord;
  readonly text: TextOf;
}

type Convert = (node: Node) => NodeRecord;

type Converter = (node: Node, convert: Convert) => NodeRecord | undefined;

const CORE_SOURCES: ReadonlySet<string> = new Set(['@better-effect/core', '@better-effect/kit']);

function unsupported(): NodeRecord {
  return { type: 'Unsupported' };
}

function keyOf(name: PropertyName, convert: Convert): NodeRecord {
  if (isIdentifier(name)) return { type: 'Identifier', name: name.text };
  if (isStringLiteral(name)) return { type: 'Literal', value: name.text };
  if (isNumericLiteral(name)) return { type: 'Literal', value: Number(name.text) };
  return isComputedPropertyName(name) ? convert(name.expression) : unsupported();
}

function propertyNode(node: ObjectLiteralElementLike, convert: Convert): NodeRecord {
  if (isSpreadAssignment(node)) return { type: 'SpreadElement' };
  const name = node.name;
  const value = isPropertyAssignment(node) ? convert(node.initializer) : unsupported();
  return {
    type: 'Property',
    computed: isComputedPropertyName(name),
    shorthand: isShorthandPropertyAssignment(node),
    key: keyOf(name, convert),
    value: isShorthandPropertyAssignment(node) ? keyOf(name, convert) : value,
  };
}

function callOf(node: CallExpression, convert: Convert): NodeRecord {
  if (node.questionDotToken !== undefined) return unsupported();
  const params = node.typeArguments?.map(convert);
  return {
    type: 'CallExpression',
    callee: convert(node.expression),
    arguments: node.arguments.map(convert),
    typeArguments: params === undefined ? undefined : { params },
  };
}

function memberOf(
  node: PropertyAccessExpression | ElementAccessExpression,
  convert: Convert,
): NodeRecord {
  if (node.questionDotToken !== undefined) return unsupported();
  const computed = isElementAccessExpression(node);
  return {
    type: 'MemberExpression',
    computed,
    object: convert(node.expression),
    property: convert(computed ? node.argumentExpression : node.name),
  };
}

function signatureOf(node: PropertySignature, convert: Convert): NodeRecord {
  return {
    type: 'TSPropertySignature',
    computed: isComputedPropertyName(node.name),
    optional: node.questionToken !== undefined,
    key: keyOf(node.name, convert),
    typeAnnotation:
      node.type === undefined
        ? undefined
        : { type: 'TSTypeAnnotation', typeAnnotation: convert(node.type) },
  };
}

function groupedTypeOf(node: Node): NodeRecord | undefined {
  if (isUnionTypeNode(node)) return { type: 'TSUnionType' };
  if (isConditionalTypeNode(node)) return { type: 'TSConditionalType' };
  if (isFunctionTypeNode(node)) return { type: 'TSFunctionType' };
  return isConstructorTypeNode(node) ? { type: 'TSConstructorType' } : undefined;
}

const CONVERTERS: readonly Converter[] = Object.freeze([
  (node) => (isIdentifier(node) ? { type: 'Identifier', name: node.text } : undefined),
  (node, convert) => (isParenthesizedExpression(node) ? convert(node.expression) : undefined),
  (node, convert) => (isCallExpression(node) ? callOf(node, convert) : undefined),
  (node, convert) =>
    isPropertyAccessExpression(node) || isElementAccessExpression(node)
      ? memberOf(node, convert)
      : undefined,
  (node, convert) =>
    isArrayLiteralExpression(node)
      ? { type: 'ArrayExpression', elements: node.elements.map(convert) }
      : undefined,
  (node) => (isSpreadElement(node) ? { type: 'SpreadElement' } : undefined),
  (node, convert) =>
    isObjectLiteralExpression(node)
      ? {
          type: 'ObjectExpression',
          properties: node.properties.map((member) => propertyNode(member, convert)),
        }
      : undefined,
  (node, convert) =>
    isArrowFunction(node)
      ? {
          type: 'ArrowFunctionExpression',
          body: isBlock(node.body) ? { type: 'BlockStatement' } : convert(node.body),
        }
      : undefined,
  (node, convert) => (isParenthesizedTypeNode(node) ? convert(node.type) : undefined),
  (node, convert) =>
    isTypeLiteralNode(node)
      ? { type: 'TSTypeLiteral', members: node.members.map(convert) }
      : undefined,
  (node, convert) => (isPropertySignature(node) ? signatureOf(node, convert) : undefined),
  (node) => groupedTypeOf(node),
]);

const ORIGIN: unique symbol = Symbol.for('@better-effect/cli/repair-origin');

interface Origin {
  readonly [ORIGIN]?: Node;
}

function hasOrigin(record: NodeRecord): record is NodeRecord & Origin {
  return Object.hasOwn(record, ORIGIN);
}

function originOf(record: NodeRecord): Node | undefined {
  return hasOrigin(record) ? record[ORIGIN] : undefined;
}

function isMissing(node: Node): boolean {
  return node.pos >= 0 && node.pos === node.end && node.kind !== SyntaxKind.EndOfFileToken;
}

export function estreeView(root: Expression, file: SourceFile): EstreeView {
  const convert: Convert = (node) => {
    let record: NodeRecord | undefined = isMissing(node) ? unsupported() : undefined;
    for (const converter of CONVERTERS) {
      record ??= converter(node, convert);
    }
    const found = record ?? unsupported();
    if (originOf(found) === undefined) Object.defineProperty(found, ORIGIN, { value: node });
    return found;
  };
  return { node: convert(root), text: (node) => originOf(node)?.getText(file) ?? '' };
}

interface CoreBindings {
  readonly names: ReadonlyMap<string, string>;
  readonly namespaces: ReadonlySet<string>;
}

function coreBindingsIn(statement: Statement): NamedImportBindings | undefined {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  const clause = statement.importClause;
  if (!CORE_SOURCES.has(statement.moduleSpecifier.text) || clause === undefined) return undefined;
  return clause.phaseModifier === SyntaxKind.TypeKeyword ? undefined : clause.namedBindings;
}

function coreBindingsOf(file: SourceFile): CoreBindings {
  const names = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const statement of file.statements) {
    const bindings = coreBindingsIn(statement);
    if (bindings !== undefined && isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    const specifiers = bindings !== undefined && isNamedImports(bindings) ? bindings.elements : [];
    for (const specifier of specifiers.filter((element) => !element.isTypeOnly)) {
      names.set(specifier.name.text, (specifier.propertyName ?? specifier.name).text);
    }
  }
  return { names, namespaces };
}

function checkerOf(file: SourceFile): TypeChecker {
  const options: CompilerOptions = { noLib: true, noResolve: true, types: [] };
  const host: CompilerHost = { ...createCompilerHost(options), getSourceFile: () => file };
  return createProgram([file.fileName], options, host).getTypeChecker();
}

function importBoundIn(file: SourceFile): (record: NodeRecord) => boolean {
  let checker: TypeChecker | undefined;
  return (record) => {
    const node = originOf(record);
    if (node?.getSourceFile() !== file) return true;
    checker ??= checkerOf(file);
    const declaration = checker.getSymbolAtLocation(node)?.declarations?.[0];
    return (
      declaration !== undefined &&
      (isImportSpecifier(declaration) || isNamespaceImport(declaration))
    );
  };
}

function identifierName(node: unknown): string | undefined {
  if (!isRecordOrArray(node) || node['type'] !== 'Identifier') return undefined;
  const name = node['name'];
  return typeof name === 'string' ? name : undefined;
}

function namespaceMember(
  callee: NodeRecord,
  namespaces: ReadonlySet<string>,
): { readonly namespace: NodeRecord; readonly member: string } | undefined {
  const object = callee['object'];
  if (
    callee['type'] !== 'MemberExpression' ||
    callee['computed'] === true ||
    !isRecordOrArray(object)
  ) {
    return undefined;
  }
  const namespace = identifierName(object);
  const member = identifierName(callee['property']);
  if (namespace === undefined || member === undefined) return undefined;
  return namespaces.has(namespace) ? { namespace: object, member } : undefined;
}

export function coreCalleeOfFile(file: SourceFile): CoreCallee {
  const { names, namespaces } = coreBindingsOf(file);
  const importBound = importBoundIn(file);
  const identifier = (callee: NodeRecord): string | undefined => {
    const name = names.get(identifierName(callee) ?? '');
    return name !== undefined && importBound(callee) ? name : undefined;
  };
  const member = (callee: NodeRecord): string | undefined => {
    const parts = namespaceMember(callee, namespaces);
    return parts !== undefined && importBound(parts.namespace) ? parts.member : undefined;
  };
  return (callee) => {
    if (!isRecordOrArray(callee)) return undefined;
    return callee['type'] === 'Identifier' ? identifier(callee) : member(callee);
  };
}
