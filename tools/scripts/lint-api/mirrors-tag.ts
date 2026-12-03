// `lint:api/mirrors-tag` (PC-107): a `@mirrors` doc tag names the package or host whose shape a type
// keeps. A tag without such a target is a finding; a public type whose tag has one is exempt from the
// other API rules.
import ts from 'typescript';
import { relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

/** The id of the rule. */
export const MIRRORS_TAG_RULE = 'mirrors-tag';

/** The doc tag the rule reads. */
export const MIRRORS_TAG = 'mirrors';

/** A whole target at the start of a tag's text: `@scope/name`, or a plain package or host name. */
export const MIRRORS_TARGET: RegExp =
  /^(?:@[a-z0-9~-][a-z0-9._~-]*\/[a-z0-9~-][a-z0-9._~-]*|[A-Za-z0-9][A-Za-z0-9._:/-]*)(?=\s|$)/;

/** What a finding says (PC-050). */
const MESSAGE =
  'has a @mirrors tag without a target: write @mirrors <package or host>, or remove the tag (PC-107)';

/** How a finding names a member that has no name of its own: a call, construct or index signature. */
const UNNAMED_MEMBER = '(signature)';

const COMMENT_END = '*/';

/** One public type whose `@mirrors` tag names what it mirrors, under one export of one entry. */
export interface MirroredDeclaration {
  readonly packageName: string;
  /** The entry the export is reached through, as its key in the export map. */
  readonly subpath: string;
  /** The export name. */
  readonly name: string;
  readonly target: string;
  readonly file: string;
  readonly line: number;
}

type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.ClassDeclaration;

/** One export of one entry, with the type declarations of ours behind it. */
interface ExportedType {
  readonly entry: ApiEntry;
  readonly exportName: string;
  readonly declarations: readonly TypeDeclaration[];
}

/** One node that may carry the tag, with the name a finding shows for it. */
interface NamedNode {
  readonly node: ts.Node;
  readonly name: string;
}

function isTypeDeclaration(node: ts.Declaration): node is TypeDeclaration {
  return (
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isClassDeclaration(node)
  );
}

/** False for declarations of the compiler's libraries and of installed packages. */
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

/** The rest of the tag's source line after the tag name, up to the end of the comment. */
function textOf(tag: ts.JSDocTag): string {
  const rest = tag.getSourceFile().text.slice(tag.tagName.end);
  const [line = ''] = rest.split('\n', 1);
  const [text = ''] = line.split(COMMENT_END, 1);
  return text.trim();
}

/** The target each `@mirrors` tag of a node names; `undefined` for a tag that names none. */
function targetsOf(node: ts.Node): readonly (string | undefined)[] {
  return ts
    .getJSDocTags(node)
    .filter((tag) => tag.tagName.text === MIRRORS_TAG)
    .map((tag) => MIRRORS_TARGET.exec(textOf(tag))?.[0]);
}

/** The line of a node, its doc comment left out. */
function placeOf(root: string, node: ts.Node): Pick<ApiFinding, 'file' | 'line'> {
  const source = node.getSourceFile();
  return {
    file: relativeFile(root, source.fileName),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
  };
}

function membersOf(declaration: TypeDeclaration): readonly (ts.TypeElement | ts.ClassElement)[] {
  if (!ts.isTypeAliasDeclaration(declaration)) return declaration.members;
  return ts.isTypeLiteralNode(declaration.type) ? declaration.type.members : [];
}

function memberName(member: ts.TypeElement | ts.ClassElement): string {
  if (ts.isConstructorDeclaration(member)) return 'constructor';
  return member.name?.getText() ?? UNNAMED_MEMBER;
}

/** The declarations of an export and their own members. */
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

/** One finding per node with a tag that names no target, under the first export that reaches it. */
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

/** The export as a mirrored one, by its first declaration with a tag that names a target. */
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

/** The mirrored exports of every entry. */
export const mirroredDeclarations: (api: PublicApi) => readonly MirroredDeclaration[] = (api) =>
  exportedTypes(api).flatMap((type) => mirroredExport(api.root, type));

/**
 * True when the finding is about one of the mirrored exports: same package, entry and export name.
 * The findings of this rule itself are never exempt.
 */
export const isExempt: (
  finding: ApiFinding,
  mirrored: readonly MirroredDeclaration[],
) => boolean = (finding, mirrored) =>
  finding.rule !== MIRRORS_TAG_RULE &&
  mirrored.some(
    (exported) =>
      exported.packageName === finding.packageName &&
      exported.subpath === finding.subpath &&
      exported.name === finding.exportName,
  );

/** The rule. */
export const mirrorsTag: ApiRule = { id: MIRRORS_TAG_RULE, check: findingsOf };
