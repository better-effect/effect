import ts from 'typescript';
import type { CoreCallee, NodeRecord, TextOf } from '@better-effect/lint';

/**
 * A TypeScript expression seen in the ESTree shape that the lint query helpers (`callSpecOf`) read, so repair asks the
 * same question the migrate rules ask instead of spelling its own query. Only the shapes those helpers read are
 * converted (calls, paths, array and object literals, arrows); anything else becomes an `Unsupported` node, for which
 * the helpers answer `undefined`.
 */
export interface EstreeView {
  readonly node: NodeRecord;
  /** Source text of a converted node (type arguments included), read from the TypeScript node it came from. */
  readonly text: TextOf;
}

type Convert = (node: ts.Node) => NodeRecord;

/** One converter: the ESTree record for `node`, or `undefined` when `node` is not its kind. */
type Converter = (node: ts.Node, convert: Convert) => NodeRecord | undefined;

const CORE_SOURCES: ReadonlySet<string> = new Set(['@better-effect/core', '@better-effect/kit']);

function unsupported(): NodeRecord {
  return { type: 'Unsupported' };
}

function isRecord(value: unknown): value is NodeRecord {
  return typeof value === 'object' && value !== null;
}

/** ESTree key of an object member name: an identifier, a literal or the expression of a computed name. */
function keyOf(name: ts.PropertyName, convert: Convert): NodeRecord {
  if (ts.isIdentifier(name)) return { type: 'Identifier', name: name.text };
  if (ts.isStringLiteral(name)) return { type: 'Literal', value: name.text };
  if (ts.isNumericLiteral(name)) return { type: 'Literal', value: Number(name.text) };
  return ts.isComputedPropertyName(name) ? convert(name.expression) : unsupported();
}

/** `Property` record of an object literal member that has a name; spreads become `SpreadElement`. */
function propertyOf(node: ts.ObjectLiteralElementLike, convert: Convert): NodeRecord {
  if (ts.isSpreadAssignment(node)) return { type: 'SpreadElement' };
  const name = node.name;
  const value = ts.isPropertyAssignment(node) ? convert(node.initializer) : unsupported();
  return {
    type: 'Property',
    computed: ts.isComputedPropertyName(name),
    shorthand: ts.isShorthandPropertyAssignment(node),
    key: keyOf(name, convert),
    value: ts.isShorthandPropertyAssignment(node) ? keyOf(name, convert) : value,
  };
}

function callOf(node: ts.CallExpression, convert: Convert): NodeRecord {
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
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
  convert: Convert,
): NodeRecord {
  if (node.questionDotToken !== undefined) return unsupported();
  const computed = ts.isElementAccessExpression(node);
  return {
    type: 'MemberExpression',
    computed,
    object: convert(node.expression),
    property: convert(computed ? node.argumentExpression : node.name),
  };
}

const CONVERTERS: readonly Converter[] = [
  (node) => (ts.isIdentifier(node) ? { type: 'Identifier', name: node.text } : undefined),
  (node, convert) => (ts.isParenthesizedExpression(node) ? convert(node.expression) : undefined),
  (node, convert) => (ts.isCallExpression(node) ? callOf(node, convert) : undefined),
  (node, convert) =>
    ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
      ? memberOf(node, convert)
      : undefined,
  (node, convert) =>
    ts.isArrayLiteralExpression(node)
      ? { type: 'ArrayExpression', elements: node.elements.map(convert) }
      : undefined,
  (node) => (ts.isSpreadElement(node) ? { type: 'SpreadElement' } : undefined),
  (node, convert) =>
    ts.isObjectLiteralExpression(node)
      ? {
          type: 'ObjectExpression',
          properties: node.properties.map((member) => propertyOf(member, convert)),
        }
      : undefined,
  (node, convert) =>
    ts.isArrowFunction(node)
      ? {
          type: 'ArrowFunctionExpression',
          body: ts.isBlock(node.body) ? { type: 'BlockStatement' } : convert(node.body),
        }
      : undefined,
];

/** The ESTree view of `root`, an expression of `file`. */
export function estreeView(root: ts.Expression, file: ts.SourceFile): EstreeView {
  const origin = new WeakMap<NodeRecord, ts.Node>();
  const convert: Convert = (node) => {
    let record: NodeRecord | undefined;
    for (const converter of CONVERTERS) {
      record ??= converter(node, convert);
    }
    const found = record ?? unsupported();
    if (!origin.has(found)) origin.set(found, node);
    return found;
  };
  return { node: convert(root), text: (node) => origin.get(node)?.getText(file) ?? '' };
}

/** Named value imports of a core module in one statement (a type-only import has none). */
function coreSpecifiers(statement: ts.Statement): readonly ts.ImportSpecifier[] {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return [];
  }
  const clause = statement.importClause;
  if (!CORE_SOURCES.has(statement.moduleSpecifier.text) || clause === undefined) return [];
  const typeOnly = clause.phaseModifier === ts.SyntaxKind.TypeKeyword;
  const bindings = typeOnly ? undefined : clause.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
}

/**
 * Resolves callees to core exports by their import binding (alias aware): `rescue` imported as `recover as rescue`
 * is `recover`; a name the file declares itself, or imports from anywhere else, is no core export.
 */
export function coreCalleeOfFile(file: ts.SourceFile): CoreCallee {
  const names = new Map<string, string>();
  for (const statement of file.statements) {
    for (const specifier of coreSpecifiers(statement)) {
      if (!specifier.isTypeOnly) {
        names.set(specifier.name.text, (specifier.propertyName ?? specifier.name).text);
      }
    }
  }
  return (callee) =>
    isRecord(callee) && callee['type'] === 'Identifier' && typeof callee['name'] === 'string'
      ? names.get(callee['name'])
      : undefined;
}
