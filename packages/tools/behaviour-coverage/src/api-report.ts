import ts from 'typescript';

const REPORT_BLOCK: Readonly<RegExp> = Object.freeze(/^```ts\r?\n([\s\S]*?)^```/m);
const ANY_MEMBER = '*';
const MEMBER_SEPARATOR = '.';

interface Declared {
  readonly name: string;
  readonly members: readonly string[];
}

function nameOf(node: ts.NamedDeclaration): readonly string[] {
  const { name } = node;
  if (name === undefined) return [];
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? [name.text] : [];
}

function namesOf(nodes: ts.NodeArray<ts.NamedDeclaration>): readonly string[] {
  return nodes.flatMap((node) => nameOf(node));
}

function typeMembers(node: ts.TypeNode | undefined): readonly string[] {
  if (node === undefined) return [];
  if (ts.isTypeLiteralNode(node)) return namesOf(node.members);
  if (ts.isParenthesizedTypeNode(node)) return typeMembers(node.type);
  return ts.isIntersectionTypeNode(node) ? node.types.flatMap((part) => typeMembers(part)) : [];
}

function declared(node: ts.NamedDeclaration, members: readonly string[]): readonly Declared[] {
  return nameOf(node).map((name) => ({ name, members }));
}

function namespaceMembers(node: ts.ModuleDeclaration): readonly string[] {
  const { body } = node;
  if (body === undefined || !ts.isModuleBlock(body)) return [];
  return body.statements.flatMap((statement) => declarationsOf(statement).map(({ name }) => name));
}

function declarationsOf(node: ts.Statement): readonly Declared[] {
  if (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) {
    return declared(node, namesOf(node.members));
  }
  if (ts.isTypeAliasDeclaration(node)) return declared(node, typeMembers(node.type));
  if (ts.isEnumDeclaration(node)) return declared(node, namesOf(node.members));
  if (ts.isFunctionDeclaration(node)) return declared(node, []);
  if (ts.isModuleDeclaration(node)) return declared(node, namespaceMembers(node));
  if (!ts.isVariableStatement(node)) return [];
  return node.declarationList.declarations.flatMap((item) =>
    declared(item, typeMembers(item.type)),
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

function exportsOf(node: ts.Statement): readonly Declared[] {
  if (ts.isExportDeclaration(node)) return exportedAgain(node);
  return isExported(node) ? declarationsOf(node) : [];
}

export function exportedNames(report: string, file: string): ReadonlySet<string> {
  const code = REPORT_BLOCK.exec(report)?.[1] ?? '';
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
  const names = source.statements
    .flatMap((statement) => exportsOf(statement))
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
