import ts from 'typescript';
import { MAPPING_DATA_KEYS, ON_EXIT, PLAIN_WORDS } from './model.ts';
import type { Hit } from './model.ts';

export function parseSource(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

function identifierText(node: ts.Node): string | undefined {
  return ts.isIdentifier(node) ? node.text : undefined;
}

export function sourceLines(text: string): string[] {
  return text.split(/\r?\n/);
}

export function lineOf(source: ts.SourceFile, position: number): number {
  return source.getLineAndCharacterOfPosition(position).line + 1;
}

function hasExport(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function bindingNames(name: ts.BindingName): ts.Node[] {
  if (!('elements' in name)) {
    return [name];
  }
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
  );
}

function exportDeclarationNames(statement: ts.ExportDeclaration): ts.Node[] {
  const clause = statement.exportClause;
  if (clause === undefined) {
    return [];
  }
  return ts.isNamedExports(clause) ? clause.elements.map((element) => element.name) : [clause.name];
}

function declarationNameOf(statement: ts.Statement): ts.Node | undefined {
  return ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
    ? statement.name
    : undefined;
}

function exportedStatementNames(statement: ts.Statement): ts.Node[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      bindingNames(declaration.name),
    );
  }
  const name = declarationNameOf(statement);
  return name === undefined ? [] : [name];
}

function statementExportNames(statement: ts.Statement): ts.Node[] {
  if (ts.isExportDeclaration(statement)) {
    return exportDeclarationNames(statement);
  }
  return hasExport(statement) ? exportedStatementNames(statement) : [];
}

function exportedNames(source: ts.SourceFile): ts.Node[] {
  return source.statements.flatMap(statementExportNames);
}

export function exportHits(file: string, text: string): Hit[] {
  const source = parseSource(file, text);
  const lines = sourceLines(text);
  const hits: Hit[] = [];
  for (const name of exportedNames(source)) {
    const identifier = name.getText(source).toLowerCase();
    const line = lineOf(source, name.getStart(source));
    for (const word of PLAIN_WORDS) {
      if (identifier.includes(word.word.toLowerCase())) {
        hits.push({ file, line, word, source: lines[line - 1] ?? '' });
      }
    }
  }
  return hits;
}

const NAMED_DECLARATION_GUARDS: readonly ((node: ts.Node) => boolean)[] = Object.freeze([
  ts.isPropertySignature,
  ts.isPropertyDeclaration,
  ts.isMethodSignature,
  ts.isMethodDeclaration,
  ts.isPropertyAssignment,
  ts.isShorthandPropertyAssignment,
  ts.isParameter,
  ts.isVariableDeclaration,
  ts.isFunctionDeclaration,
  ts.isClassDeclaration,
  ts.isInterfaceDeclaration,
  ts.isTypeAliasDeclaration,
  ts.isEnumMember,
  ts.isGetAccessorDeclaration,
  ts.isSetAccessorDeclaration,
  ts.isExportSpecifier,
]);

function hasDeclaredName(node: ts.Node): node is ts.Node & { readonly name: ts.Node } {
  return NAMED_DECLARATION_GUARDS.some((guard) => guard(node));
}

function declaredName(node: ts.Node): ts.Node | undefined {
  return hasDeclaredName(node) ? node.name : undefined;
}

function isScopeOptionsMember(node: ts.Node): boolean {
  if (!ts.isPropertySignature(node) && !ts.isMethodSignature(node)) {
    return false;
  }
  const owner = node.parent;
  if (ts.isInterfaceDeclaration(owner)) {
    return owner.name.text === 'ScopeOptions';
  }
  return (
    ts.isTypeLiteralNode(owner) &&
    ts.isTypeAliasDeclaration(owner.parent) &&
    owner.parent.name.text === 'ScopeOptions'
  );
}

function isScopeCallOptions(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node)) {
    return false;
  }
  const literal = node.parent;
  const call = literal.parent;
  if (!ts.isCallExpression(call) || call.arguments[1] !== literal) {
    return false;
  }
  const callee = call.expression;
  return (
    identifierText(callee) === 'scope' ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'scope')
  );
}

function nameText(node: ts.Node): string | undefined {
  return identifierText(node) ?? (ts.isStringLiteralLike(node) ? node.text : undefined);
}

export function onExitHit(file: string, line: number, source: string): Hit {
  return { file, line, word: ON_EXIT, source };
}

export function onExitCodeHits(file: string, text: string, firstLine: number): Hit[] {
  const source = parseSource(file, text);
  const lines = sourceLines(text);
  const lowered = ON_EXIT.word.toLowerCase();
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    const name = declaredName(node);
    if (
      name !== undefined &&
      nameText(name)?.toLowerCase() === lowered &&
      !isScopeOptionsMember(node) &&
      !isScopeCallOptions(node)
    ) {
      const line = lineOf(source, name.getStart(source));
      hits.push(onExitHit(file, firstLine + line - 1, lines[line - 1] ?? ''));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

export function isMappingDataKey(node: ts.Node): boolean {
  const parent = node.parent;
  return (
    ts.isStringLiteral(node) &&
    node.text === ON_EXIT.word &&
    ts.isPropertyAssignment(parent) &&
    parent.initializer === node &&
    MAPPING_DATA_KEYS.includes(identifierText(parent.name) ?? '')
  );
}
