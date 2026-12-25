import ts from 'typescript';

const REPORT_BLOCK: Readonly<RegExp> = Object.freeze(/^```ts\r?\n([\s\S]*?)^```/m);
const ANY_MEMBER = '*';
const MEMBER_SEPARATOR = '.';

interface Declared {
  readonly name: string;
  readonly members: readonly string[];
}

type LocalType = ts.InterfaceDeclaration | ts.ClassDeclaration | ts.TypeAliasDeclaration;

interface Scope {
  readonly locals: ReadonlyMap<string, readonly LocalType[]>;
  readonly seen: ReadonlySet<string>;
}

function nameOf(node: ts.NamedDeclaration): readonly string[] {
  const { name } = node;
  if (name === undefined) return [];
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return [name.text];
  if (!ts.isComputedPropertyName(name)) return [];
  return ts.isStringLiteralLike(name.expression) ? [name.expression.text] : [];
}

function namesOf(nodes: ts.NodeArray<ts.NamedDeclaration>): readonly string[] {
  return nodes.flatMap((node) => nameOf(node));
}

function isLocalType(node: ts.Statement): node is LocalType {
  return (
    ts.isInterfaceDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isTypeAliasDeclaration(node)
  );
}

function localTypes(statements: ts.NodeArray<ts.Statement>): Scope['locals'] {
  const locals = new Map<string, readonly LocalType[]>();
  for (const node of statements.filter((statement) => isLocalType(statement))) {
    for (const name of nameOf(node)) locals.set(name, [...(locals.get(name) ?? []), node]);
  }
  return locals;
}

function referencedMembers(name: string, scope: Scope): readonly string[] {
  if (scope.seen.has(name)) return [];
  const inner = { locals: scope.locals, seen: new Set([...scope.seen, name]) };
  return (scope.locals.get(name) ?? []).flatMap((node) => localMembers(node, inner));
}

function localMembers(node: LocalType, scope: Scope): readonly string[] {
  if (ts.isTypeAliasDeclaration(node)) return typeMembers(node.type, scope);
  const bases = node.heritageClauses?.flatMap((clause) => [...clause.types]) ?? [];
  const inherited = bases.flatMap(({ expression }) =>
    ts.isIdentifier(expression) ? referencedMembers(expression.text, scope) : [],
  );
  return [...namesOf(node.members), ...inherited];
}

function commonMembers(alternatives: readonly (readonly string[])[]): readonly string[] {
  const [first = [], ...rest] = alternatives;
  return first.filter((member) => rest.every((members) => members.includes(member)));
}

function typeMembers(node: ts.TypeNode | undefined, scope: Scope): readonly string[] {
  if (node === undefined) return [];
  if (ts.isTypeLiteralNode(node)) return namesOf(node.members);
  if (ts.isParenthesizedTypeNode(node)) return typeMembers(node.type, scope);
  if (ts.isTypeReferenceNode(node)) {
    return ts.isIdentifier(node.typeName) ? referencedMembers(node.typeName.text, scope) : [];
  }
  if (ts.isUnionTypeNode(node)) {
    return commonMembers(node.types.map((part) => typeMembers(part, scope)));
  }
  return ts.isIntersectionTypeNode(node)
    ? node.types.flatMap((part) => typeMembers(part, scope))
    : [];
}

function declared(node: ts.NamedDeclaration, members: readonly string[]): readonly Declared[] {
  return nameOf(node).map((name) => ({ name, members }));
}

function namespaceMembers(node: ts.ModuleDeclaration, scope: Scope): readonly string[] {
  const { body } = node;
  if (body === undefined || !ts.isModuleBlock(body)) return [];
  return body.statements.flatMap((statement) =>
    declarationsOf(statement, scope).map(({ name }) => name),
  );
}

function declarationsOf(node: ts.Statement, scope: Scope): readonly Declared[] {
  if (isLocalType(node)) return declared(node, localMembers(node, scope));
  if (ts.isEnumDeclaration(node)) return declared(node, namesOf(node.members));
  if (ts.isFunctionDeclaration(node)) return declared(node, []);
  if (ts.isModuleDeclaration(node)) return declared(node, namespaceMembers(node, scope));
  if (!ts.isVariableStatement(node)) return [];
  return node.declarationList.declarations.flatMap((item) =>
    declared(item, typeMembers(item.type, scope)),
  );
}

function isExported(node: ts.Statement): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node) ?? [];
  return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function exportedAgain(node: ts.ExportDeclaration): readonly Declared[] {
  const clause = node.exportClause;
  if (clause === undefined) return [];
  const names = ts.isNamedExports(clause)
    ? clause.elements.map((element) => element.name.text)
    : [clause.name.text];
  return names.map((name) => ({ name, members: [ANY_MEMBER] }));
}

function exportsOf(node: ts.Statement, scope: Scope): readonly Declared[] {
  if (ts.isExportDeclaration(node)) return exportedAgain(node);
  return isExported(node) ? declarationsOf(node, scope) : [];
}

export function exportedNames(report: string, file: string): ReadonlySet<string> {
  const code = REPORT_BLOCK.exec(report)?.[1] ?? '';
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
  const scope: Scope = { locals: localTypes(source.statements), seen: new Set() };
  const names = source.statements
    .flatMap((statement) => exportsOf(statement, scope))
    .flatMap(({ name, members }) => [
      name,
      ...members.map((member) => `${name}${MEMBER_SEPARATOR}${member}`),
    ]);
  return new Set(names);
}

export function isInReport(names: ReadonlySet<string>, name: string): boolean {
  if (names.has(name)) return true;
  const [type, member] = name.split(MEMBER_SEPARATOR);
  return member !== undefined && names.has(`${String(type)}${MEMBER_SEPARATOR}${ANY_MEMBER}`);
}
