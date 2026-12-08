import ts from 'typescript';
import {
  isClassDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
} from '../airlocks/ts-nodes.ts';
import { relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

export const MIRRORS_TAG_RULE = 'mirrors-tag';

export const MIRRORS_TAG = 'mirrors';

export const MIRRORS_TARGET: RegExp =
  /^(?:@[a-z0-9~-][a-z0-9._~-]*\/[a-z0-9~-][a-z0-9._~-]*|[A-Za-z0-9][A-Za-z0-9._:/-]*)(?=\s|$)/;

const MESSAGE =
  'has a @mirrors tag without a target: write @mirrors <package or host>, or remove the tag (PC-107)';

const UNNAMED_MEMBER = '(signature)';

const COMMENT_END = '*/';

export interface MirroredDeclaration {
  readonly packageName: string;
  readonly subpath: string;
  readonly name: string;
  readonly target: string;
  readonly file: string;
  readonly line: number;
}

type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.ClassDeclaration;

interface ExportedType {
  readonly entry: ApiEntry;
  readonly exportName: string;
  readonly declarations: readonly TypeDeclaration[];
}

interface NamedNode {
  readonly node: ts.Node;
  readonly name: string;
}

function isTypeDeclaration(node: ts.Declaration): node is TypeDeclaration {
  return isInterfaceDeclaration(node) || isTypeAliasDeclaration(node) || isClassDeclaration(node);
}

function isOurs(program: ts.Program, node: ts.Node): boolean {
  const source = node.getSourceFile();
  return !program.isSourceFileDefaultLibrary(source) && !source.fileName.includes('/node_modules/');
}

function exportedType(api: PublicApi, entry: ApiEntry, exported: ts.Symbol): ExportedType {
  const symbol =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : api.program.getTypeChecker().getAliasedSymbol(exported);
  const declarations = (symbol.declarations ?? [])
    .filter(isTypeDeclaration)
    .filter((node) => isOurs(api.program, node));
  return { entry, exportName: exported.name, declarations };
}

function typesOfEntry(api: PublicApi, entry: ApiEntry): readonly ExportedType[] {
  const checker = api.program.getTypeChecker();
  const source = api.program.getSourceFile(entry.file);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return checker
    .getExportsOfModule(moduleSymbol)
    .map((exported) => exportedType(api, entry, exported));
}

function exportedTypes(api: PublicApi): readonly ExportedType[] {
  return api.entries.flatMap((entry) => typesOfEntry(api, entry));
}

function textOf(tag: ts.JSDocTag): string {
  const rest = tag.getSourceFile().text.slice(tag.tagName.end);
  const [line = ''] = rest.split('\n', 1);
  const [text = ''] = line.split(COMMENT_END, 1);
  return text.trim();
}

function targetsOf(node: ts.Node): readonly (string | undefined)[] {
  return ts
    .getJSDocTags(node)
    .filter((tag) => tag.tagName.text === MIRRORS_TAG)
    .map((tag) => MIRRORS_TARGET.exec(textOf(tag))?.[0]);
}

function placeOf(root: string, node: ts.Node): Pick<ApiFinding, 'file' | 'line'> {
  const source = node.getSourceFile();
  return {
    file: relativeFile(root, source.fileName),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
  };
}

function membersOf(declaration: TypeDeclaration): readonly (ts.TypeElement | ts.ClassElement)[] {
  if (!isTypeAliasDeclaration(declaration)) return declaration.members;
  return isTypeLiteralNode(declaration.type) ? declaration.type.members : [];
}

function memberName(member: ts.TypeElement | ts.ClassElement): string {
  if (ts.isConstructorDeclaration(member)) return 'constructor';
  return member.name?.getText() ?? UNNAMED_MEMBER;
}

function namedNodes({ exportName, declarations }: ExportedType): readonly NamedNode[] {
  return declarations.flatMap((declaration) => [
    { node: declaration, name: exportName },
    ...membersOf(declaration).map((member) => ({
      node: member,
      name: `${exportName}.${memberName(member)}`,
    })),
  ]);
}

function toFinding(root: string, type: ExportedType, { node, name }: NamedNode): ApiFinding {
  const { entry, exportName } = type;
  return {
    rule: MIRRORS_TAG_RULE,
    packageName: entry.packageName,
    subpath: entry.subpath,
    exportName,
    ...placeOf(root, node),
    name,
    message: MESSAGE,
  };
}

function findingsOf(api: PublicApi): readonly ApiFinding[] {
  const findings = new Map<ts.Node, ApiFinding>();
  for (const type of exportedTypes(api)) {
    for (const named of namedNodes(type)) {
      if (findings.has(named.node) || !targetsOf(named.node).includes(undefined)) continue;
      findings.set(named.node, toFinding(api.root, type, named));
    }
  }
  return [...findings.values()];
}

function mirroredExport(root: string, type: ExportedType): readonly MirroredDeclaration[] {
  const tagged = type.declarations.flatMap((declaration) => {
    const target = targetsOf(declaration).find((found) => found !== undefined);
    return target === undefined ? [] : [{ declaration, target }];
  });
  return tagged.slice(0, 1).map(({ declaration, target }) => ({
    packageName: type.entry.packageName,
    subpath: type.entry.subpath,
    name: type.exportName,
    target,
    ...placeOf(root, declaration),
  }));
}

export function mirroredDeclarations(api: PublicApi): readonly MirroredDeclaration[] {
  return exportedTypes(api).flatMap((type) => mirroredExport(api.root, type));
}

export function isExempt(finding: ApiFinding, mirrored: readonly MirroredDeclaration[]): boolean {
  return (
    finding.rule !== MIRRORS_TAG_RULE &&
    mirrored.some(
      (exported) =>
        exported.packageName === finding.packageName &&
        exported.subpath === finding.subpath &&
        exported.name === finding.exportName,
    )
  );
}

export const mirrorsTag: ApiRule = { id: MIRRORS_TAG_RULE, check: findingsOf };
