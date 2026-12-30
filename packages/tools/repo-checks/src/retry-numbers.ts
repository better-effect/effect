import ts from 'typescript';
import {
  LIBRARY,
  memberOf,
  nodesUnder,
  optionOf,
  pathOf,
  peeled,
  problemLines,
  scanOf,
  valuesOf,
} from './recipe-source.ts';
import type { Aliases, Constants, RecipeSource, Scan } from './recipe-source.ts';

const RETRY_CALLS: ReadonlySet<string> = new Set(
  ['airlock', 'retry', 'exponential', 'jitter', 'maxElapsed'].map((name) => `${LIBRARY}.${name}`),
);
const RETRY_OPTIONS: readonly string[] = Object.freeze([
  'times',
  'delay',
  'policy',
  'base',
  'factor',
  'min',
  'max',
  'maxDelay',
]);
const RETRY_WORDS: ReadonlySet<string> = new Set([
  'RETRY',
  'RETRIES',
  'RETRIED',
  'TRY',
  'TRIES',
  'ATTEMPT',
  'ATTEMPTS',
  'BACKOFF',
]);
const COUNT_WORDS: ReadonlySet<string> = new Set(['COUNT', 'INDEX', 'NUMBER', 'LEFT']);
const OTHER_WORDS: ReadonlySet<string> = new Set([
  'STATUS',
  'STATUSES',
  'CODE',
  'CODES',
  'AFTER',
  'ON',
]);
const COMPARISONS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);
const SCALES: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanLessThanToken,
  ts.SyntaxKind.AsteriskEqualsToken,
]);
const SUMS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
]);
const IS_RETRY_NUMBER = 'is a retry number; import it from the policies module';

function isOne(node: ts.Node): boolean {
  if (ts.isPrefixUnaryExpression(node)) return isOne(node.operand);
  return ts.isNumericLiteral(node) && node.text === '1';
}

function steppedFrom(node: ts.Node): ts.Expression | undefined {
  if (!ts.isBinaryExpression(node) || !SUMS.has(node.operatorToken.kind)) return undefined;
  const left = peeled(node.left);
  const right = peeled(node.right);
  if (isOne(right) && !ts.isNumericLiteral(left)) return left;
  return isOne(left) && !ts.isNumericLiteral(right) ? right : undefined;
}

function isNumber(node: ts.Expression): boolean {
  if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
  if (ts.isPrefixUnaryExpression(node)) return isNumber(node.operand);
  if (!ts.isBinaryExpression(node) || COMPARISONS.has(node.operatorToken.kind)) return false;
  const base = steppedFrom(node);
  if (base !== undefined) return isNumber(base);
  return isNumber(peeled(node.left)) || isNumber(peeled(node.right));
}

function isFunction(node: ts.Expression): boolean {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function literalsIn(body: ts.Expression): readonly ts.Node[] {
  return nodesUnder(body).filter(
    (node) => ts.isNumericLiteral(node) && isNumber(node) && steppedFrom(node.parent) === undefined,
  );
}

function returnedBy(value: ts.Expression): readonly ts.Expression[] {
  if (ts.isArrowFunction(value) && !ts.isBlock(value.body)) return [value.body];
  return nodesUnder(value).flatMap((node) =>
    ts.isReturnStatement(node) && node.expression !== undefined ? [node.expression] : [],
  );
}

function operandsOf(value: ts.Expression): readonly ts.Expression[] {
  if (!ts.isBinaryExpression(value)) return [];
  const { kind } = value.operatorToken;
  return SUMS.has(kind) || SCALES.has(kind) ? [value.left, value.right] : [];
}

function partsOf(value: ts.Expression, constants: Constants): readonly ts.Expression[] {
  if (ts.isArrayLiteralExpression(value)) return value.elements;
  if (ts.isObjectLiteralExpression(value)) {
    return RETRY_OPTIONS.flatMap((key) => optionOf(value, key, constants));
  }
  return operandsOf(value);
}

function numbersIn(
  expression: ts.Expression,
  constants: Constants,
  trail: ReadonlySet<ts.Node> = new Set(),
): readonly ts.Node[] {
  return valuesOf(expression, constants).flatMap((value) =>
    trail.has(value) ? [] : numbersOf(value, constants, new Set([...trail, value])),
  );
}

function numbersOf(
  value: ts.Expression,
  constants: Constants,
  trail: ReadonlySet<ts.Node>,
): readonly ts.Node[] {
  if (isNumber(value)) return [value];
  if (isFunction(value)) {
    const named = returnedBy(value).filter((returned) => !isNumber(peeled(returned)));
    return [
      ...literalsIn(value),
      ...named.flatMap((returned) => numbersIn(returned, constants, trail)),
    ];
  }
  const base = steppedFrom(value);
  if (base !== undefined) return numbersIn(base, constants, trail);
  return partsOf(value, constants).flatMap((part) => numbersIn(part, constants, trail));
}

function wordsOf(name: string): readonly string[] {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/gu, '$1_$2')
    .toUpperCase()
    .split('_');
}

function saysRetry(name: string): boolean {
  const words = wordsOf(name);
  return (
    words.some((word) => RETRY_WORDS.has(word)) && !words.some((word) => OTHER_WORDS.has(word))
  );
}

function namesTries(name: string): boolean {
  const last = wordsOf(name).at(-1) ?? '';
  return saysRetry(name) && (RETRY_WORDS.has(last) || COUNT_WORDS.has(last));
}

function isMathCall(node: ts.CallExpression, aliases: Aliases): boolean {
  return pathOf(node.expression, aliases)?.startsWith('Math.') === true;
}

function countedParts(node: ts.Expression, aliases: Aliases): readonly ts.Expression[] {
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) return [node.operand];
  if (ts.isCallExpression(node)) return isMathCall(node, aliases) ? node.arguments : [];
  if (!ts.isBinaryExpression(node)) return [];
  const { kind } = node.operatorToken;
  return SUMS.has(kind) || SCALES.has(kind) ? [node.left, node.right] : [];
}

function countsTries(expression: ts.Expression, aliases: Aliases): boolean {
  const node = peeled(expression);
  const name = ts.isIdentifier(node) ? node.text : memberOf(node)?.key;
  if (name !== undefined) return namesTries(name);
  return countedParts(node, aliases).some((part) => countsTries(part, aliases));
}

function withoutOne(numbers: readonly ts.Node[]): readonly ts.Node[] {
  return numbers.filter((node) => !isOne(node));
}

function numbersBesideTries(
  sides: readonly ts.Expression[],
  { aliases, constants }: Scan,
): readonly ts.Node[] {
  const counts = sides.filter((side) => countsTries(side, aliases));
  const beside = sides.filter((side) => counts.some((count) => count !== side));
  return withoutOne(beside.flatMap((side) => numbersIn(side, constants)));
}

function loopNumbers(node: ts.Node, scan: Scan): readonly ts.Node[] {
  if (ts.isCallExpression(node)) {
    return isMathCall(node, scan.aliases) ? numbersBesideTries(node.arguments, scan) : [];
  }
  if (!ts.isBinaryExpression(node)) return [];
  const { kind } = node.operatorToken;
  const isLimit = COMPARISONS.has(kind) || SCALES.has(kind);
  return isLimit ? numbersBesideTries([node.left, node.right], scan) : [];
}

function callNumbers(node: ts.Node, { aliases, constants }: Scan): readonly ts.Node[] {
  if (!ts.isCallExpression(node)) return [];
  if (!RETRY_CALLS.has(pathOf(node.expression, aliases) ?? '')) return [];
  return node.arguments
    .filter((argument) => !valuesOf(argument, constants).some(isFunction))
    .flatMap((argument) => numbersIn(argument, constants));
}

function isConstant(node: ts.Node | undefined): boolean {
  if (node === undefined || !ts.isVariableDeclaration(node)) return false;
  return (node.parent.flags & ts.NodeFlags.Const) !== 0;
}

function isBinding(node: ts.Node): boolean {
  return ts.isVariableDeclaration(node) || ts.isParameter(node);
}

function startsCount(node: ts.Node): boolean {
  return isOne(node) && !isConstant(ts.findAncestor(node, isBinding));
}

function declaredNumbers(node: ts.Node, { constants }: Scan): readonly ts.Node[] {
  if (!ts.isVariableDeclaration(node) && !ts.isParameter(node)) return [];
  const { name, initializer } = node;
  if (initializer === undefined || !ts.isIdentifier(name) || !saysRetry(name.text)) return [];
  if (isFunction(peeled(initializer))) return [];
  const numbers = numbersIn(initializer, constants);
  if (!isConstant(node)) return withoutOne(numbers);
  return numbers.filter((found) => !startsCount(found));
}

function isInside(node: ts.Node, outer: ReadonlySet<ts.Node>): boolean {
  if (ts.isSourceFile(node)) return false;
  return outer.has(node.parent) || isInside(node.parent, outer);
}

export function retryNumbers(source: RecipeSource): readonly string[] {
  const scan = scanOf(source);
  const readers = [callNumbers, declaredNumbers, loopNumbers];
  const numbers = new Set(
    scan.nodes.flatMap((node) => readers.flatMap((read) => read(node, scan))),
  );
  const findings = [...numbers]
    .filter((node) => !isInside(node, numbers))
    .map((node) => ({ node, words: IS_RETRY_NUMBER }));
  return problemLines(source.file, scan.source, findings);
}
