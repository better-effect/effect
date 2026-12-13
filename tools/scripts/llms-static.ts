import ts from 'typescript';
import { isTypeOnly } from '@better-effect/tools-lint-api';
import type { ApiEntry } from '@better-effect/tools-lint-api';
import { isArray } from '@better-effect/kernel/guards';
import { WRITE_TRAPS } from './llms-model.ts';
import type { ExportKind, ManifestEntry, ManifestExport } from './llms-model.ts';
type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

const NOT_STATIC: unique symbol = Symbol('not static');
type Static = JsonValue | typeof NOT_STATIC;

export interface Context {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly active: Set<ts.Node>;
}

export function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

// oxlint-disable-next-line local/no-guard-copy -- narrows a JsonValue to a JSON object type
function isJsonObject(value: JsonValue): value is Readonly<Record<string, JsonValue>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return isArray(value);
}

function stripWrappers(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return stripWrappers(node.expression);
  }
  return node;
}

function unaliased(context: Context, symbol: ts.Symbol | undefined): ts.Symbol | undefined {
  if (symbol === undefined) return undefined;
  return (symbol.flags & ts.SymbolFlags.Alias) === 0
    ? symbol
    : context.checker.getAliasedSymbol(symbol);
}

function resolvedSymbol(context: Context, node: ts.Node): ts.Symbol | undefined {
  return unaliased(context, context.checker.getSymbolAtLocation(node));
}

function isBuiltIn(context: Context, node: ts.Expression, name: string): boolean {
  if (!ts.isIdentifier(node) || node.text !== name) return false;
  const declarations = context.checker.getSymbolAtLocation(node)?.declarations ?? [];
  return (
    declarations.length > 0 &&
    declarations.every((declaration) =>
      context.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    )
  );
}

function constInitializer(symbol: ts.Symbol | undefined): ts.VariableDeclaration | undefined {
  const declaration = symbol?.valueDeclaration;
  if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
  const isConst = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
  return isConst && declaration.initializer !== undefined ? declaration : undefined;
}

function readLiteral(node: ts.Expression): Static {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  return NOT_STATIC;
}

function readElements(context: Context, elements: readonly ts.Expression[]): Static {
  const items: JsonValue[] = [];
  for (const element of elements) {
    const spread = ts.isSpreadElement(element);
    const value = readStatic(context, spread ? element.expression : element);
    if (value === NOT_STATIC) return NOT_STATIC;
    if (!spread) items.push(value);
    else if (isJsonArray(value)) items.push(...value);
    else return NOT_STATIC;
  }
  return items;
}

function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text === '__proto__' ? undefined : name.text;
  }
  return undefined;
}

function readMember(context: Context, member: ts.ObjectLiteralElementLike): Static {
  if (ts.isPropertyAssignment(member)) return readStatic(context, member.initializer);
  if (!ts.isShorthandPropertyAssignment(member)) return NOT_STATIC;
  return readDeclaration(
    context,
    unaliased(context, context.checker.getShorthandAssignmentValueSymbol(member)),
  );
}

function readObject(context: Context, node: ts.ObjectLiteralExpression): Static {
  const entries: [string, JsonValue][] = [];
  for (const member of node.properties) {
    const key = ts.isSpreadAssignment(member) ? undefined : propertyName(member.name);
    const value = key === undefined ? NOT_STATIC : readMember(context, member);
    if (key === undefined || value === NOT_STATIC) return NOT_STATIC;
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function readDeclaration(context: Context, symbol: ts.Symbol | undefined): Static {
  const declaration = constInitializer(symbol);
  const initializer = declaration?.initializer;
  if (declaration === undefined || initializer === undefined) return NOT_STATIC;
  if (context.active.has(declaration)) return NOT_STATIC;
  context.active.add(declaration);
  try {
    return readStatic(context, initializer);
  } finally {
    context.active.delete(declaration);
  }
}

function readProperty(context: Context, node: ts.PropertyAccessExpression): Static {
  const owner = readStatic(context, node.expression);
  if (owner === NOT_STATIC || !isJsonObject(owner)) return NOT_STATIC;
  const found = Object.entries(owner).find(([key]) => key === node.name.text);
  return found === undefined ? NOT_STATIC : found[1];
}

function writesOnly(context: Context, handler: ts.Expression): boolean {
  const target = stripWrappers(handler);
  const resolved = ts.isIdentifier(target)
    ? constInitializer(resolvedSymbol(context, target))?.initializer
    : target;
  const literal = resolved === undefined ? undefined : stripWrappers(resolved);
  if (literal === undefined || !ts.isObjectLiteralExpression(literal)) return false;
  return literal.properties.every((member) => {
    if (ts.isSpreadAssignment(member)) return false;
    const key = propertyName(member.name);
    return key !== undefined && WRITE_TRAPS.includes(key);
  });
}

function readCall(context: Context, node: ts.CallExpression): Static {
  const callee = node.expression;
  const [argument, ...rest] = node.arguments;
  const frozen =
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'freeze' &&
    isBuiltIn(context, callee.expression, 'Object');
  return frozen && argument !== undefined && rest.length === 0
    ? readStatic(context, argument)
    : NOT_STATIC;
}

function readNew(context: Context, node: ts.NewExpression): Static {
  const [target, handler, ...rest] = node.arguments ?? [];
  const readThrough =
    isBuiltIn(context, node.expression, 'Proxy') &&
    target !== undefined &&
    handler !== undefined &&
    rest.length === 0 &&
    writesOnly(context, handler);
  return readThrough ? readStatic(context, target) : NOT_STATIC;
}

function readStatic(context: Context, expression: ts.Expression): Static {
  const node = stripWrappers(expression);
  if (ts.isArrayLiteralExpression(node)) return readElements(context, node.elements);
  if (ts.isObjectLiteralExpression(node)) return readObject(context, node);
  if (ts.isIdentifier(node)) return readDeclaration(context, resolvedSymbol(context, node));
  if (ts.isPropertyAccessExpression(node)) return readProperty(context, node);
  if (ts.isCallExpression(node)) return readCall(context, node);
  if (ts.isNewExpression(node)) return readNew(context, node);
  return readLiteral(node);
}

function constantValue(context: Context, symbol: ts.Symbol): string | undefined {
  const value = readDeclaration(context, symbol);
  return value === NOT_STATIC ? undefined : JSON.stringify(value);
}

function kindOf(symbol: ts.Symbol, typeOnly: boolean): ExportKind {
  const has = (flags: ts.SymbolFlags): boolean => (symbol.flags & flags) !== 0;
  if (!typeOnly && has(ts.SymbolFlags.Class)) return 'class';
  if (!typeOnly && has(ts.SymbolFlags.Function)) return 'function';
  if (!typeOnly && has(ts.SymbolFlags.Value)) return 'constant';
  return has(ts.SymbolFlags.Interface) ? 'interface' : 'type';
}

function summaryOf(context: Context, symbol: ts.Symbol): string {
  const text = ts.displayPartsToString(symbol.getDocumentationComment(context.checker)).trim();
  const [firstLine = ''] = text.split(/\r?\n/);
  const stop = firstLine.indexOf('. ');
  const sentence = stop === -1 ? firstLine : firstLine.slice(0, stop + 1);
  return sentence.replaceAll(/\s+/g, ' ').trim();
}

function exportOf(context: Context, exported: ts.Symbol): ManifestExport {
  const symbol =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : context.checker.getAliasedSymbol(exported);
  const kind = kindOf(symbol, isTypeOnly(context.checker, exported));
  const base = { name: exported.name, kind, summary: summaryOf(context, symbol) };
  if (kind !== 'constant') return base;
  const value = constantValue(context, symbol);
  return value === undefined ? { ...base, computed: true } : { ...base, value };
}

export function entryOf(context: Context, entry: ApiEntry): ManifestEntry {
  const source = context.program.getSourceFile(entry.file);
  const moduleSymbol =
    source === undefined ? undefined : context.checker.getSymbolAtLocation(source);
  const exported =
    moduleSymbol === undefined ? [] : context.checker.getExportsOfModule(moduleSymbol);
  return {
    subpath: entry.subpath,
    exports: exported
      .map((symbol) => exportOf(context, symbol))
      .toSorted((left, right) => compareText(left.name, right.name)),
  };
}
