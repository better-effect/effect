import ts from 'typescript';

export const LINT_CELL_TOKEN: RegExp = Object.freeze(
  /(?<ticks>`+)(?<code>[\s\S]*?)(?<!`)\k<ticks>(?!`)|[(),]|`+|[^`(),\s]+/u,
);
export const LINT_MARKER: RegExp = Object.freeze(/(?:^|\W)[Ll]int$/u);
export const LINT_RULE_NAME: RegExp = Object.freeze(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u);
const OPEN = '(';
const CLOSE = ')';
const COMMA = ',';
const SINGLE_FENCE = 1;

interface CellToken {
  readonly text: string;
  readonly name: string | undefined;
}

function ruleName(ticks: string | undefined, code: string | undefined): string | undefined {
  if (ticks?.length !== SINGLE_FENCE || code === undefined) return undefined;
  return LINT_RULE_NAME.test(code) ? code : undefined;
}

function cellTokens(cell: string): readonly CellToken[] {
  const pattern = new RegExp(LINT_CELL_TOKEN, 'gu');
  return Array.from(cell.matchAll(pattern), (match) => ({
    text: match[0],
    name: ruleName(match.groups?.['ticks'], match.groups?.['code']),
  }));
}

function skipParentheticals(tokens: readonly CellToken[], start: number): number {
  let index = start;
  while (tokens[index]?.text === OPEN) {
    let depth = 0;
    do {
      const text = tokens[index]?.text;
      if (text === OPEN) depth += 1;
      if (text === CLOSE) depth -= 1;
      index += 1;
    } while (depth > 0 && index < tokens.length);
  }
  return index;
}

function readList(tokens: readonly CellToken[], start: number, names: Set<string>): number {
  let index = skipParentheticals(tokens, start);
  let expectName = true;
  for (;;) {
    const token = tokens[index];
    if (token === undefined) return index;
    const name: string | undefined = token.name;
    if (expectName && name !== undefined) {
      names.add(name);
      expectName = false;
    } else if (token.text === COMMA) {
      expectName = true;
    } else {
      return index;
    }
    index = skipParentheticals(tokens, index + 1);
  }
}

function isMarker(token: CellToken | undefined): boolean {
  return token !== undefined && token.name === undefined && LINT_MARKER.test(token.text);
}

export function lintRuleNames(cell: string): readonly string[] {
  const tokens = cellTokens(cell);
  const names = new Set<string>();
  let index = 0;
  while (index < tokens.length) {
    index = isMarker(tokens[index]) ? readList(tokens, index + 1, names) : index + 1;
  }
  return [...names];
}

const REGISTRY_EXPORT = 'rules';
const OBJECT_GLOBAL = 'Object';
const OBJECT_PASS_THROUGH: readonly string[] = ['freeze', 'fromEntries', 'entries'];
const KEY_KEEPING_METHOD = 'map';

type Scope = ReadonlyMap<string, ts.Expression>;

function moduleScope(file: ts.SourceFile): Scope {
  const scope = new Map<string, ts.Expression>();
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined) {
        scope.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return scope;
}

function isTransparent(
  node: ts.Expression,
): node is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.SatisfiesExpression
  | ts.NonNullExpression {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

function unwrapped(node: ts.Expression): ts.Expression {
  return isTransparent(node) ? unwrapped(node.expression) : node;
}

function boundKey(callback: ts.ArrowFunction): string | undefined {
  const parameter = callback.parameters[0];
  if (parameter === undefined || parameter.dotDotDotToken !== undefined) return undefined;
  if (!ts.isArrayBindingPattern(parameter.name)) return undefined;
  const element = parameter.name.elements[0];
  if (element === undefined || !ts.isBindingElement(element)) return undefined;
  if (element.dotDotDotToken !== undefined) return undefined;
  return ts.isIdentifier(element.name) ? element.name.text : undefined;
}

function keepsKeys(callback: ts.Expression | undefined): boolean {
  if (callback === undefined || !ts.isArrowFunction(callback)) return false;
  const key = boundKey(callback);
  if (key === undefined || ts.isBlock(callback.body)) return false;
  const entry = unwrapped(callback.body);
  if (!ts.isArrayLiteralExpression(entry)) return false;
  const first = entry.elements[0];
  return first !== undefined && ts.isIdentifier(first) && first.text === key;
}

function passedThrough(call: ts.CallExpression): ts.Expression | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.name.text;
  const isStatic = ts.isIdentifier(callee.expression) && callee.expression.text === OBJECT_GLOBAL;
  if (isStatic) return OBJECT_PASS_THROUGH.includes(method) ? call.arguments[0] : undefined;
  const isKept = method === KEY_KEEPING_METHOD && keepsKeys(call.arguments[0]);
  return isKept ? callee.expression : undefined;
}

function backingObject(
  node: ts.Expression,
  scope: Scope,
  seen: ReadonlySet<string>,
): ts.ObjectLiteralExpression | undefined {
  if (ts.isObjectLiteralExpression(node)) return node;
  if (ts.isIdentifier(node)) {
    const initializer = scope.get(node.text);
    if (initializer === undefined || seen.has(node.text)) return undefined;
    return backingObject(initializer, scope, new Set([...seen, node.text]));
  }
  if (ts.isCallExpression(node)) {
    const next = passedThrough(node);
    return next === undefined ? undefined : backingObject(next, scope, seen);
  }
  if (isTransparent(node)) return backingObject(node.expression, scope, seen);
  return undefined;
}

function isExported(statement: ts.VariableStatement): boolean {
  return (ts.getModifiers(statement) ?? []).some(
    (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
  );
}

function registryObject(file: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
  const scope = moduleScope(file);
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement) || !isExported(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const { name, initializer } = declaration;
      if (ts.isIdentifier(name) && name.text === REGISTRY_EXPORT && initializer !== undefined) {
        return backingObject(initializer, scope, new Set([name.text]));
      }
    }
  }
  return undefined;
}

function ruleKey(property: ts.ObjectLiteralElementLike): string | undefined {
  if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
    return undefined;
  }
  const { name } = property;
  return ts.isStringLiteral(name) && LINT_RULE_NAME.test(name.text) ? name.text : undefined;
}

export function registeredRuleNames(text: string): readonly string[] {
  const file = ts.createSourceFile('registry.ts', text, ts.ScriptTarget.Latest);
  const registry = registryObject(file);
  return (registry?.properties ?? []).flatMap((property) => ruleKey(property) ?? []);
}
