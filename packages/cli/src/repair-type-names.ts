import { KNOWN_NAMES, callSpecOf } from '@better-effect/lint/internal';
import type { CoreCallee } from '@better-effect/lint/internal';
import type { BindingName, Block, CallExpression, Expression, Node, SourceFile } from 'typescript';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isClassDeclaration,
  isEnumDeclaration,
  isFunctionExpression,
  isIdentifier,
  isInterfaceDeclaration,
  isOmittedExpression,
  isParameter,
  isSourceFile,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  isVariableDeclaration,
  isVariableStatement,
} from 'typescript';
import { estreeView } from './repair-estree.ts';
import { importedNames } from './repair-spec-text.ts';
import type { Addition } from './repair-spec-text.ts';

export interface SpecReader {
  readonly file: SourceFile;
  readonly coreOf: CoreCallee;
}

export function isNamedCall(node: Node, name: string): node is CallExpression {
  return isCallExpression(node) && isIdentifier(node.expression) && node.expression.text === name;
}

export function typeOfArgument(
  arg: Expression,
  kind: Addition['kind'],
  reader: SpecReader,
): string | undefined {
  const view = estreeView(arg, reader.file);
  const spec = callSpecOf(view.node, reader.coreOf, view.text);
  const type = kind === 'errors' ? spec?.error : spec?.deps;
  if (type === undefined || type === '') return undefined;
  return inScopeAtSpec(type, arg) ? type : undefined;
}

function inScopeAtSpec(type: string, arg: Expression): boolean {
  const inner = namesBoundIn(arg);
  for (const [, root] of type.matchAll(/typeof ([A-Za-z_$][\w$]*)/g)) {
    if (root === undefined || inner.has(root) || isLocalToOp(root, arg)) return false;
  }
  return true;
}

function namesBoundIn(node: Node): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (at: Node): void => {
    if (isParameter(at) || isVariableDeclaration(at)) addBoundNames(at.name, names);
    forEachChild(at, visit);
  };
  visit(node);
  return names;
}

function addBoundNames(binding: BindingName, names: Set<string>): void {
  if (isIdentifier(binding)) {
    names.add(binding.text);
    return;
  }
  for (const element of binding.elements) {
    if (!isOmittedExpression(element)) addBoundNames(element.name, names);
  }
}

export function coreTypesIn(type: string): readonly string[] {
  const core = new Set(
    KNOWN_NAMES.filter((known) => known.from === '@better-effect/core').map((known) => known.name),
  );
  const names = new Set<string>();
  const visit = (node: Node): void => {
    if (isTypeReferenceNode(node) && isIdentifier(node.typeName) && core.has(node.typeName.text))
      names.add(node.typeName.text);
    forEachChild(node, visit);
  };
  visit(createSourceFile('spec.ts', `type Spec = ${type};`, ScriptTarget.Latest));
  return [...names];
}

export function moduleNames(file: SourceFile): ReadonlySet<string> {
  const names = new Set(importedNames(file));
  for (const statement of file.statements) {
    if (
      (isClassDeclaration(statement) ||
        isInterfaceDeclaration(statement) ||
        isTypeAliasDeclaration(statement) ||
        isEnumDeclaration(statement)) &&
      statement.name !== undefined
    )
      names.add(statement.name.text);
  }
  return names;
}

function blockDeclares(block: Block, name: string): boolean {
  return block.statements.some(
    (statement) =>
      isVariableStatement(statement) &&
      statement.declarationList.declarations.some((d) => bindsName(d.name, name)),
  );
}

function scopeVerdict(at: Node, name: string): boolean | undefined {
  if (isArrowFunction(at) || isFunctionExpression(at)) {
    if (at.parameters.some((p) => bindsName(p.name, name))) return true;
    const outer = at.parent;
    if (isCallExpression(outer) && isNamedCall(outer.expression, 'op')) return false;
  }
  return isBlock(at) && blockDeclares(at, name) ? true : undefined;
}

function isLocalToOp(root: string, from: Node): boolean {
  for (let at: Node = from.parent; !isSourceFile(at); at = at.parent) {
    const verdict = scopeVerdict(at, root);
    if (verdict !== undefined) return verdict;
  }
  return false;
}

function bindsName(binding: BindingName, name: string): boolean {
  if (isIdentifier(binding)) return binding.text === name;
  return binding.elements.some(
    (element) => !isOmittedExpression(element) && bindsName(element.name, name),
  );
}
