import ts from 'typescript';
import {
  TITLE_CALLEES,
  SUITE_CALLEE,
  RUNNER_MODULE,
  FOCUS_MODIFIER,
  calleeOf,
  unwrap,
  declaredName,
  suiteCalls,
  staticMember,
  rootOf,
} from './test-id-syntax.ts';
import type { Facts } from './test-id-syntax.ts';

/** Focus discovery: walks every bound suite, skipped ones too, and tells whether a focus is among the calls. */
export function discoverFocus(calls: readonly ts.CallExpression[], facts: Facts): boolean {
  let found = false;
  for (const call of calls) {
    const callee = calleeOf(call);
    if (callee === undefined || !facts.bound.has(callee.root)) continue;
    if (!TITLE_CALLEES.includes(callee.root)) continue;
    if (callee.modifiers.includes(FOCUS_MODIFIER)) {
      facts.focused.add(call);
      found = true;
    }
    if (callee.root !== SUITE_CALLEE) continue;
    const below = discoverFocus(suiteCalls(call), facts);
    facts.focusBelow.set(call, below);
    found = found || below;
  }
  return found;
}

/** The value declarations of the file by name. */
export type Bindings = ReadonlyMap<string, readonly ts.Node[]>;

export function bindingsOf(nodes: readonly ts.Node[]): Bindings {
  const bindings = new Map<string, ts.Node[]>();
  for (const node of nodes) {
    const name = declaredName(node);
    if (name !== undefined) bindings.set(name, [...(bindings.get(name) ?? []), node]);
  }
  return bindings;
}

export function isScope(node: ts.Node): boolean {
  if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)) return true;
  if (ts.isCaseBlock(node) || ts.isCatchClause(node) || ts.isFunctionLike(node)) return true;
  return ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node);
}

/** The node whose text the declared name is visible in; a function or class expression names itself. */
export function scopeOf(declaration: ts.Node): ts.Node | undefined {
  if (ts.isFunctionExpression(declaration) || ts.isClassExpression(declaration)) {
    return declaration;
  }
  return ts.findAncestor(declaration.parent, isScope);
}

/** The nearest declaration that the identifier refers to where it stands; undefined for a global. */
export function bindingOf(use: ts.Identifier, bindings: Bindings): ts.Node | undefined {
  const declarations = bindings.get(use.text) ?? [];
  const declares = (scope: ts.Node): boolean =>
    declarations.some((declaration) => scopeOf(declaration) === scope);
  const scope = ts.findAncestor(use, declares);
  return declarations.find((declaration) => scopeOf(declaration) === scope);
}

export function isRunnerImport(declaration: ts.Node): boolean {
  if (!ts.isImportSpecifier(declaration) && !ts.isNamespaceImport(declaration)) return false;
  const from = ts.findAncestor(declaration, ts.isImportDeclaration)?.moduleSpecifier;
  return from !== undefined && ts.isStringLiteral(from) && from.text === RUNNER_MODULE;
}

/** The expression that a variable, or a name destructured from it, takes its value from. */
export function valueSource(declaration: ts.Node): ts.Expression | undefined {
  let node = declaration;
  while (ts.isBindingElement(node)) node = node.parent.parent;
  return ts.isVariableDeclaration(node) ? node.initializer : undefined;
}

/**
 * True when the identifier means the runner or a part of it where it stands: a value import of the
 * runner module, a local variable taken from one, or an undeclared title callee (a global).
 */
export function meansRunner(
  use: ts.Identifier,
  bindings: Bindings,
  seen: ReadonlySet<ts.Node>,
): boolean {
  const declaration = bindingOf(use, bindings);
  if (declaration === undefined) return TITLE_CALLEES.includes(use.text);
  if (isRunnerImport(declaration)) return true;
  const source = seen.has(declaration) ? undefined : valueSource(declaration);
  const root = source === undefined ? undefined : rootOf(source);
  return root !== undefined && meansRunner(root, bindings, new Set([...seen, declaration]));
}

/** The text of a property name that the source spells out. */
export function nameText(name: ts.Node): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  if (!ts.isComputedPropertyName(name)) return undefined;
  const key = unwrap(name.expression);
  return ts.isStringLiteralLike(key) ? key.text : undefined;
}

/** The expression that `node` takes the focus modifier from, by a member access or by destructuring. */
export function focusSource(node: ts.Node): ts.Expression | undefined {
  const member = staticMember(node);
  if (member !== undefined) return member.name === FOCUS_MODIFIER ? member.object : undefined;
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) return undefined;
  const taken = nameText(node.propertyName ?? node.name);
  return taken === FOCUS_MODIFIER ? valueSource(node) : undefined;
}

/** The member accesses along the callee of a call. */
export function calleeLinks(call: ts.CallExpression): readonly ts.Node[] {
  const links: ts.Node[] = [];
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target)) {
    links.push(target);
    target = target.expression;
  }
  return links;
}

/**
 * A reference to the focus API outside the focused calls that discovery saw (in a branch, a helper, a
 * test body, under a local name, a namespace, a bracket key or a destructuring) may skip any test of
 * the file, so the file then proves nothing (Q119, DL-199).
 */
export function hasUnseenFocus(nodes: readonly ts.Node[], facts: Facts): boolean {
  const bindings = bindingsOf(nodes);
  const seen = new Set([...facts.focused].flatMap(calleeLinks));
  return nodes.some((node) => {
    const source = seen.has(node) ? undefined : focusSource(node);
    const root = source === undefined ? undefined : rootOf(source);
    return root !== undefined && meansRunner(root, bindings, new Set());
  });
}
