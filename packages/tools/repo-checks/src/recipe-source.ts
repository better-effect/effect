import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';

export interface RecipeSource {
  readonly file: string;
  readonly text: string;
}

interface Alias {
  readonly path: string;
  readonly imported: boolean;
}

interface Member {
  readonly owner: ts.Expression;
  readonly key: string;
}

export type Aliases = ReadonlyMap<string, Alias>;
export type Constants = ReadonlyMap<string, readonly ts.Expression[]>;

export interface Scan {
  readonly source: ts.SourceFile;
  readonly nodes: readonly ts.Node[];
  readonly aliases: Aliases;
  readonly constants: Constants;
}

export interface Finding {
  readonly node: ts.Node;
  readonly words: string;
}

export const LIBRARY = '@better-effect';
const HOSTS: ReadonlySet<string> = new Set(['globalThis', 'global', 'self', 'window']);
export const CLOCK_PATHS: ReadonlySet<string> = new Set([
  'setTimeout',
  'setInterval',
  'Date.now',
  'performance.now',
  'process.hrtime',
  'process.uptime',
  'Atomics.wait',
  'Atomics.waitAsync',
  'Bun.sleep',
  'Bun.sleepSync',
  'Bun.nanoseconds',
  'scheduler.wait',
  'AbortSignal.timeout',
  `${LIBRARY}.DEFAULT_CLOCK`,
]);
const TRACKED_ROOTS: ReadonlySet<string> = new Set([
  'Date',
  ...[...CLOCK_PATHS].map((path) => path.split('.')[0] ?? path),
]);
const CHOICES: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
]);

function isErased(node: ts.Node): boolean {
  return ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);
}

export function nodesUnder(root: ts.Node): readonly ts.Node[] {
  const nodes: ts.Node[] = [root];
  for (const node of nodes) {
    ts.forEachChild(node, (child) => {
      if (!isErased(child)) nodes.push(child);
    });
  }
  return nodes;
}

export function peeled(node: ts.Expression): ts.Expression {
  const wrapped =
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAwaitExpression(node);
  return wrapped ? peeled(node.expression) : node;
}

function keyOf(name: ts.Node): string | undefined {
  if (ts.isIdentifier(name)) return name.text;
  const key = ts.isComputedPropertyName(name) ? peeled(name.expression) : name;
  return ts.isStringLiteralLike(key) ? key.text : undefined;
}

export function memberOf(node: ts.Expression): Member | undefined {
  if (ts.isPropertyAccessExpression(node)) return { owner: node.expression, key: node.name.text };
  if (!ts.isElementAccessExpression(node)) return undefined;
  const key = peeled(node.argumentExpression);
  return ts.isStringLiteralLike(key) ? { owner: node.expression, key: key.text } : undefined;
}

export function modulePath(specifier: string): string {
  return specifier.startsWith(`${LIBRARY}/`) ? LIBRARY : specifier.replace(/^node:/u, '');
}

function joined(owner: string, key: string): string {
  if (key === '') return owner;
  const path = owner === '' ? key : `${owner}.${key}`;
  return HOSTS.has(path) ? '' : path;
}

export function loadedModule(node: ts.Node): ts.StringLiteralLike | undefined {
  const loads = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
  const specifier = loads ? node.arguments[0] : undefined;
  return specifier !== undefined && ts.isStringLiteralLike(specifier) ? specifier : undefined;
}

export function pathOf(expression: ts.Expression, aliases: Aliases): string | undefined {
  const node = peeled(expression);
  if (ts.isIdentifier(node)) return aliases.get(node.text)?.path ?? joined('', node.text);
  const specifier = loadedModule(node);
  if (specifier !== undefined) return modulePath(specifier.text);
  const member = memberOf(node);
  if (member === undefined) return undefined;
  const owner = pathOf(member.owner, aliases);
  return owner === undefined ? undefined : joined(owner, member.key);
}

function isTracked(path: string): boolean {
  return path === '' || TRACKED_ROOTS.has(path.split('.')[0] ?? path);
}

function addImports(node: ts.ImportDeclaration, aliases: Map<string, Alias>): void {
  const clause = node.importClause;
  if (clause === undefined || !ts.isStringLiteral(node.moduleSpecifier)) return;
  const path = modulePath(node.moduleSpecifier.text);
  const bindings = clause.namedBindings;
  if (clause.name !== undefined) aliases.set(clause.name.text, { path, imported: true });
  if (bindings === undefined) return;
  if (ts.isNamespaceImport(bindings)) {
    aliases.set(bindings.name.text, { path, imported: true });
    return;
  }
  for (const { name, propertyName } of bindings.elements) {
    aliases.set(name.text, { path: joined(path, (propertyName ?? name).text), imported: true });
  }
}

function addNames(name: ts.BindingName, path: string, aliases: Map<string, Alias>): void {
  if (ts.isIdentifier(name)) {
    const hidesImport = aliases.get(name.text)?.imported === true;
    if (isTracked(path) && !hidesImport) aliases.set(name.text, { path, imported: false });
    return;
  }
  if (ts.isArrayBindingPattern(name)) return;
  for (const element of name.elements) {
    const isRest = element.dotDotDotToken !== undefined;
    const key = isRest ? '' : keyOf(element.propertyName ?? element.name);
    if (key !== undefined) addNames(element.name, joined(path, key), aliases);
  }
}

export function scanOf({ file, text }: RecipeSource): Scan {
  const source = parseSource(file, text);
  const nodes = nodesUnder(source);
  const aliases = new Map<string, Alias>();
  const constants = new Map<string, readonly ts.Expression[]>();
  for (const node of nodes) {
    if (ts.isImportDeclaration(node)) addImports(node, aliases);
    if (!ts.isVariableDeclaration(node) || node.initializer === undefined) continue;
    const path = pathOf(node.initializer, aliases);
    if (path !== undefined) addNames(node.name, path, aliases);
    if (!ts.isIdentifier(node.name)) continue;
    const { text: name } = node.name;
    constants.set(name, [...(constants.get(name) ?? []), node.initializer]);
  }
  return { source, nodes, aliases, constants };
}

function branchesOf(
  node: ts.Expression,
  constants: Constants,
  seen: Set<ts.Node>,
): readonly ts.Expression[] | undefined {
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (ts.isBinaryExpression(node) && CHOICES.has(node.operatorToken.kind)) {
    return [node.left, node.right];
  }
  if (ts.isIdentifier(node)) return constants.get(node.text);
  const member = memberOf(node);
  if (member === undefined) return undefined;
  const found = valuesOf(member.owner, constants, seen).flatMap((owner) =>
    optionOf(owner, member.key, constants, seen),
  );
  return found.length === 0 ? undefined : found;
}

export function valuesOf(
  expression: ts.Expression,
  constants: Constants,
  seen: Set<ts.Node> = new Set(),
): readonly ts.Expression[] {
  const node = peeled(expression);
  if (seen.has(node)) return [];
  seen.add(node);
  const branches = branchesOf(node, constants, seen);
  if (branches === undefined) return [node];
  return branches.flatMap((branch) => valuesOf(branch, constants, seen));
}

function propertyValues(
  property: ts.ObjectLiteralElementLike,
  key: string,
  constants: Constants,
  seen: Set<ts.Node>,
): readonly ts.Expression[] {
  if (ts.isSpreadAssignment(property)) {
    return valuesOf(property.expression, constants, seen).flatMap((value) =>
      optionOf(value, key, constants, seen),
    );
  }
  if (keyOf(property.name) !== key) return [];
  if (ts.isPropertyAssignment(property)) return [property.initializer];
  return ts.isShorthandPropertyAssignment(property) ? [property.name] : [];
}

export function optionOf(
  node: ts.Expression,
  key: string,
  constants: Constants,
  seen: Set<ts.Node> = new Set(),
): readonly ts.Expression[] {
  if (!ts.isObjectLiteralExpression(node)) return [];
  for (const property of node.properties.toReversed()) {
    const values = propertyValues(property, key, constants, seen);
    if (values.length > 0) return values;
  }
  return [];
}

function codeOf(node: ts.Node): string {
  return ts.isStringLiteralLike(node) ? node.text : node.getText().replaceAll(/\s+/gu, ' ');
}

export function problemLines(
  file: string,
  source: ts.SourceFile,
  findings: readonly Finding[],
): string[] {
  return findings
    .toSorted((left, right) => left.node.getStart() - right.node.getStart())
    .map(({ node, words }) => {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      return `${file}:${String(line + 1)}: \`${codeOf(node)}\` ${words}`;
    });
}
