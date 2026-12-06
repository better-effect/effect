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

const CONVERTERS: readonly Converter[] = Object.freeze([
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
]);

const ORIGIN: unique symbol = Symbol('origin');

/** A record that carries the TypeScript node it came from, under the module's symbol. */
type Traced = NodeRecord & { readonly [ORIGIN]?: ts.Node };

/** The TypeScript node a record came from, if one was recorded. */
function originOf(record: Traced): ts.Node | undefined {
  return record[ORIGIN];
}

/** A node the parser made up for a token it did not find (`use(f.)` lacks the name): zero width at a real position. */
function isMissing(node: ts.Node): boolean {
  return node.pos >= 0 && node.pos === node.end && node.kind !== ts.SyntaxKind.EndOfFileToken;
}

/** The ESTree view of `root`, an expression of `file`. */
export function estreeView(root: ts.Expression, file: ts.SourceFile): EstreeView {
  const convert: Convert = (node) => {
    let record: NodeRecord | undefined = isMissing(node) ? unsupported() : undefined;
    for (const converter of CONVERTERS) {
      record ??= converter(node, convert);
    }
    const found = record ?? unsupported();
    if (originOf(found) === undefined) {
      Object.defineProperty(found, ORIGIN, { value: node });
    }
    return found;
  };
  return { node: convert(root), text: (node) => originOf(node)?.getText(file) ?? '' };
}

/** Value names a file imports from core: named imports by local name (alias aware) and namespace imports. */
interface CoreBindings {
  readonly names: ReadonlyMap<string, string>;
  readonly namespaces: ReadonlySet<string>;
}

/** The value bindings of a core import statement (a type-only import has none). */
function coreBindingsIn(statement: ts.Statement): ts.NamedImportBindings | undefined {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  const clause = statement.importClause;
  if (!CORE_SOURCES.has(statement.moduleSpecifier.text) || clause === undefined) return undefined;
  return clause.phaseModifier === ts.SyntaxKind.TypeKeyword ? undefined : clause.namedBindings;
}

function coreBindingsOf(file: ts.SourceFile): CoreBindings {
  const names = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const statement of file.statements) {
    const bindings = coreBindingsIn(statement);
    if (bindings !== undefined && ts.isNamespaceImport(bindings))
      namespaces.add(bindings.name.text);
    const specifiers =
      bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
    for (const specifier of specifiers.filter((element) => !element.isTypeOnly)) {
      names.set(specifier.name.text, (specifier.propertyName ?? specifier.name).text);
    }
  }
  return { names, namespaces };
}

/** A checker over `file` alone (no lib, no module resolution): enough to tell which declaration a name binds to. */
function checkerOf(file: ts.SourceFile): ts.TypeChecker {
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, types: [] };
  const host: ts.CompilerHost = { ...ts.createCompilerHost(options), getSourceFile: () => file };
  return ts.createProgram([file.fileName], options, host).getTypeChecker();
}

/**
 * True when an identifier record names the file's import binding where it stands: the checker symbol of its node is
 * declared by an import, not by a parameter or local that shadows it. A record with no node in `file` (built by hand)
 * has no use site and keeps the file-level answer.
 */
function importBoundIn(file: ts.SourceFile): (record: NodeRecord) => boolean {
  let checker: ts.TypeChecker | undefined;
  return (record) => {
    const node = originOf(record);
    if (node === undefined || node.getSourceFile() !== file) return true;
    checker ??= checkerOf(file);
    const declaration = checker.getSymbolAtLocation(node)?.declarations?.[0];
    return (
      declaration !== undefined &&
      (ts.isImportSpecifier(declaration) || ts.isNamespaceImport(declaration))
    );
  };
}

/** The string `name` of an `Identifier` record, or undefined. */
function identifierName(node: unknown): string | undefined {
  if (!isRecord(node) || node['type'] !== 'Identifier') return undefined;
  const name = node['name'];
  return typeof name === 'string' ? name : undefined;
}

/** `ns.member` with a plain property where `ns` is a core namespace: the `ns` record and the member (as lint reads it). */
function namespaceMember(
  callee: NodeRecord,
  namespaces: ReadonlySet<string>,
): { readonly namespace: NodeRecord; readonly member: string } | undefined {
  const object = callee['object'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true || !isRecord(object)) {
    return undefined;
  }
  const namespace = identifierName(object);
  const member = identifierName(callee['property']);
  if (namespace === undefined || member === undefined) return undefined;
  return namespaces.has(namespace) ? { namespace: object, member } : undefined;
}

/**
 * Resolves callees to core exports by their import binding (alias aware), at the callee's use site: `rescue` imported
 * as `recover as rescue` is `recover`, `core.all` with `import * as core` is `all`; a name the file declares itself,
 * imports from anywhere else, or that a parameter or local shadows where it is called, is no core export.
 */
export function coreCalleeOfFile(file: ts.SourceFile): CoreCallee {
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
    if (!isRecord(callee)) return undefined;
    return callee['type'] === 'Identifier' ? identifier(callee) : member(callee);
  };
}
