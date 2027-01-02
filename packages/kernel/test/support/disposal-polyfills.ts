import ts from 'typescript';
import { panic } from '../../src/panic.ts';
import { sourceFileOf } from './airlocks/source-file.ts';

export interface DisposalPolyfill {
  readonly line: number;
  readonly member: string;
}

interface CheckedSource {
  readonly source: ts.SourceFile;
  readonly checker: ts.TypeChecker;
}

interface Definer {
  readonly owner: string;
  readonly method: string;
  readonly literalKeys: boolean;
  readonly everySource: boolean;
}

interface PropertyKey {
  readonly name: string;
  readonly node: ts.Node;
}

const GLOBAL_OBJECTS: readonly string[] = ['globalThis', 'global', 'self', 'window'];
const DISPOSAL_MEMBERS: readonly string[] = ['asyncDispose', 'dispose'];
const DEFINERS: readonly Definer[] = [
  { owner: 'Object', method: 'assign', literalKeys: true, everySource: true },
  { owner: 'Object', method: 'defineProperties', literalKeys: true, everySource: false },
  { owner: 'Object', method: 'defineProperty', literalKeys: false, everySource: false },
  { owner: 'Reflect', method: 'defineProperty', literalKeys: false, everySource: false },
  { owner: 'Reflect', method: 'set', literalKeys: false, everySource: false },
];
const COMPILER_OPTIONS: ts.CompilerOptions = {
  noLib: true,
  noResolve: true,
  types: [],
  strict: true,
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  moduleDetection: ts.ModuleDetectionKind.Force,
};

function sameFile(name: string, file: string): boolean {
  return name === file || name.endsWith(`/${file}`);
}

function sourceFromHost(
  name: string,
  text: string,
  languageVersionOrOptions: ts.ScriptTarget | ts.CreateSourceFileOptions,
): ts.SourceFile {
  if (typeof languageVersionOrOptions === 'number') return sourceFileOf(name, text);
  return ts.createSourceFile(name, text, languageVersionOrOptions, true, ts.ScriptKind.TS);
}

function compilerHost(file: string, text: string): ts.CompilerHost {
  return {
    getSourceFile: (name, languageVersionOrOptions) =>
      sameFile(name, file) ? sourceFromHost(name, text, languageVersionOrOptions) : undefined,
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => sameFile(name, file),
    readFile: (name) => (sameFile(name, file) ? text : undefined),
  };
}

function programOf(file: string, text: string): CheckedSource {
  const program = ts.createProgram([file], COMPILER_OPTIONS, compilerHost(file, text));
  const source = program.getSourceFiles().find((candidate) => sameFile(candidate.fileName, file));
  if (source === undefined) return panic(new Error(`missing source ${file}`));
  return { source, checker: program.getTypeChecker() };
}

function isWrapper(
  expression: ts.Expression,
): expression is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.TypeAssertion
  | ts.NonNullExpression
  | ts.SatisfiesExpression {
  return (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isNonNullExpression(expression) ||
    ts.isSatisfiesExpression(expression)
  );
}

function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (isWrapper(current)) current = current.expression;
  return current;
}

function isStatementDeclaration(node: ts.Node): node is ts.Declaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node)
  );
}

function isBindingDeclaration(node: ts.Node): node is ts.Declaration {
  return ts.isVariableDeclaration(node) || ts.isParameter(node);
}

function isValueDeclaration(node: ts.Node): node is ts.Declaration {
  return isStatementDeclaration(node) || isBindingDeclaration(node);
}

function isTypeDeclaration(node: ts.Node): node is ts.Declaration {
  return ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);
}

function hasAmbientModifier(node: ts.Declaration): boolean {
  return (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient) !== 0;
}

function isAmbientDeclaration(node: ts.Node): boolean {
  let current = node;
  while (!ts.isSourceFile(current)) {
    if (isTypeDeclaration(current)) return true;
    if (isValueDeclaration(current) && hasAmbientModifier(current)) return true;
    current = current.parent;
  }
  return false;
}

function symbolDeclarations(symbol: ts.Symbol | undefined): readonly ts.Declaration[] {
  if (symbol === undefined) return [];
  return symbol.declarations ?? [];
}

function isGlobalIdentifier(node: ts.Identifier, checker: ts.TypeChecker): boolean {
  const declarations = symbolDeclarations(checker.getSymbolAtLocation(node));
  if (declarations.length === 0) return true;
  return declarations.every(isAmbientDeclaration);
}

function identifierText(name: ts.MemberName): string | undefined {
  return ts.isIdentifier(name) ? name.text : undefined;
}

function stringKey(expression: ts.Expression): PropertyKey | undefined {
  const inner = unwrap(expression);
  if (!ts.isStringLiteralLike(inner)) return undefined;
  return { name: inner.text, node: inner };
}

function memberText(expression: ts.Expression): string | undefined {
  const inner = unwrap(expression);
  if (ts.isPropertyAccessExpression(inner)) return identifierText(inner.name);
  if (!ts.isElementAccessExpression(inner)) return undefined;
  return stringKey(inner.argumentExpression)?.name;
}

function ownerExpression(expression: ts.Expression): ts.Expression | undefined {
  const inner = unwrap(expression);
  if (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)) {
    return inner.expression;
  }
  return undefined;
}

function isGlobalObject(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  return GLOBAL_OBJECTS.some((name) => isGlobalNamed(expression, name, checker));
}

function isGlobalNamed(expression: ts.Expression, name: string, checker: ts.TypeChecker): boolean {
  const inner = unwrap(expression);
  if (ts.isIdentifier(inner)) return inner.text === name && isGlobalIdentifier(inner, checker);
  const member = memberText(inner);
  const owner = ownerExpression(inner);
  if (member !== name || owner === undefined) return false;
  return isGlobalObject(owner, checker);
}

function isDisposalMember(name: string): boolean {
  return DISPOSAL_MEMBERS.includes(name);
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function disposalMember(expression: ts.Expression, checker: ts.TypeChecker): string | undefined {
  const member = memberText(expression);
  if (member === undefined || !isDisposalMember(member)) return undefined;
  const owner = ownerExpression(expression);
  if (owner === undefined || !isGlobalNamed(owner, 'Symbol', checker)) return undefined;
  return member;
}

function isAssignmentKind(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.EqualsToken && kind <= ts.SyntaxKind.CaretEqualsToken;
}

function isAssignmentExpression(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && isAssignmentKind(node.operatorToken.kind);
}

function recordElement(
  element: ts.Expression,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  if (ts.isOmittedExpression(element)) return;
  if (ts.isSpreadElement(element)) {
    recordTarget(element.expression, source, checker, reports);
    return;
  }
  recordTarget(element, source, checker, reports);
}

function recordProperty(
  property: ts.ObjectLiteralElement,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  if (ts.isSpreadAssignment(property)) {
    recordTarget(property.expression, source, checker, reports);
    return;
  }
  if (!ts.isPropertyAssignment(property)) return;
  recordTarget(property.initializer, source, checker, reports);
}

function recordTarget(
  expression: ts.Expression,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  const inner = unwrap(expression);
  if (isAssignmentExpression(inner)) return;
  if (ts.isArrayLiteralExpression(inner)) {
    for (const element of inner.elements) recordElement(element, source, checker, reports);
    return;
  }
  if (ts.isObjectLiteralExpression(inner)) {
    for (const property of inner.properties) recordProperty(property, source, checker, reports);
    return;
  }
  const member = disposalMember(inner, checker);
  if (member === undefined) return;
  reports.push({ line: lineOf(source, inner), member });
}

function recordAssignment(
  node: ts.Node,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  if (!ts.isBinaryExpression(node) || !isAssignmentKind(node.operatorToken.kind)) return;
  recordTarget(node.left, source, checker, reports);
}

function loopTarget(node: ts.Node): ts.Expression | undefined {
  if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
    return ts.isVariableDeclarationList(node.initializer) ? undefined : node.initializer;
  }
  return undefined;
}

function recordLoop(
  node: ts.Node,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  const target = loopTarget(node);
  if (target === undefined) return;
  recordTarget(target, source, checker, reports);
}

function propertyName(property: ts.ObjectLiteralElement): ts.PropertyName | undefined {
  if (ts.isPropertyAssignment(property)) return property.name;
  if (ts.isShorthandPropertyAssignment(property)) return property.name;
  if (ts.isMethodDeclaration(property)) return property.name;
  if (ts.isGetAccessor(property) || ts.isSetAccessor(property)) return property.name;
  return undefined;
}

function keyName(name: ts.PropertyName): PropertyKey | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return { name: name.text, node: name };
  }
  if (!ts.isComputedPropertyName(name)) return undefined;
  return stringKey(name.expression);
}

function propertyKey(property: ts.ObjectLiteralElement): PropertyKey | undefined {
  const name = propertyName(property);
  if (name === undefined) return undefined;
  return keyName(name);
}

function recordLiteralKeys(
  expression: ts.Expression,
  source: ts.SourceFile,
  reports: DisposalPolyfill[],
): void {
  const inner = unwrap(expression);
  if (!ts.isObjectLiteralExpression(inner)) return;
  for (const property of inner.properties) {
    const key = propertyKey(property);
    if (key === undefined || !isDisposalMember(key.name)) continue;
    reports.push({ line: lineOf(source, key.node), member: key.name });
  }
}

function sourceArguments(call: ts.CallExpression, everySource: boolean): readonly ts.Expression[] {
  const rest = call.arguments.slice(1);
  if (everySource) return rest;
  const first = rest[0];
  return first === undefined ? [] : [first];
}

function recordSourceKeys(
  call: ts.CallExpression,
  everySource: boolean,
  source: ts.SourceFile,
  reports: DisposalPolyfill[],
): void {
  for (const argument of sourceArguments(call, everySource)) {
    recordLiteralKeys(argument, source, reports);
  }
}

function recordStringArgument(
  call: ts.CallExpression,
  source: ts.SourceFile,
  reports: DisposalPolyfill[],
): void {
  const key = call.arguments[1];
  if (key === undefined) return;
  const named = stringKey(key);
  if (named === undefined || !isDisposalMember(named.name)) return;
  reports.push({ line: lineOf(source, named.node), member: named.name });
}

function definerOf(callee: ts.Expression, checker: ts.TypeChecker): Definer | undefined {
  const method = memberText(callee);
  const owner = ownerExpression(callee);
  if (method === undefined || owner === undefined) return undefined;
  return DEFINERS.find(
    (entry) => entry.method === method && isGlobalNamed(owner, entry.owner, checker),
  );
}

function recordCall(
  node: ts.Node,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  if (!ts.isCallExpression(node)) return;
  const definer = definerOf(node.expression, checker);
  const target = node.arguments[0];
  if (definer === undefined || target === undefined || !isGlobalNamed(target, 'Symbol', checker)) {
    return;
  }
  if (definer.literalKeys) {
    recordSourceKeys(node, definer.everySource, source, reports);
    return;
  }
  recordStringArgument(node, source, reports);
}

function visit(
  node: ts.Node,
  source: ts.SourceFile,
  checker: ts.TypeChecker,
  reports: DisposalPolyfill[],
): void {
  recordAssignment(node, source, checker, reports);
  recordLoop(node, source, checker, reports);
  recordCall(node, source, checker, reports);
  ts.forEachChild(node, (child) => {
    visit(child, source, checker, reports);
  });
}

export function disposalPolyfillsOf(file: string, text: string): readonly DisposalPolyfill[] {
  const { source, checker } = programOf(file, text);
  const reports: DisposalPolyfill[] = [];
  visit(source, source, checker, reports);
  return reports;
}
