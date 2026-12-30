import ts from 'typescript';
import { compareText } from './lint-api-signals-sites.ts';
import { entryExports, relativeFile } from './lint-api-symbols.ts';
import { isPublicMember } from './lint-api/bytes-walk.ts';
import { isExempt, mirroredDeclarations } from './lint-api/mirrors-tag.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from './lint-api-types.ts';

export const NO_ENUM_RULE = 'no-enum';

export const HOST_PACKAGE_SEGMENT = '/node_modules/';

export const noEnumMessage = (name: string): string =>
  `is the TypeScript enum "${name}": replace it with a string literal union such as "fast" | "slow", and a const object for the names if you need them (PC-030)`;

interface Walk {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly seen: Set<ts.Type>;
  readonly enums: Set<ts.EnumDeclaration>;
}

interface Candidate {
  readonly declaration: ts.EnumDeclaration;
  readonly finding: ApiFinding;
}

const isOurs = (program: ts.Program, node: ts.Node): boolean => {
  const source = node.getSourceFile();
  return (
    !program.isSourceFileDefaultLibrary(source) && !source.fileName.includes(HOST_PACKAGE_SEGMENT)
  );
};

const isObjectType = (type: ts.Type): type is ts.ObjectType =>
  (type.flags & ts.TypeFlags.Object) !== 0;

const isReference = (type: ts.ObjectType): type is ts.TypeReference =>
  (type.objectFlags & ts.ObjectFlags.Reference) !== 0;

function enumsOf(symbol: ts.Symbol | undefined): readonly ts.EnumDeclaration[] {
  return (symbol?.declarations ?? []).flatMap((declaration) => {
    if (ts.isEnumDeclaration(declaration)) return [declaration];
    return ts.isEnumMember(declaration) ? [declaration.parent] : [];
  });
}

function noteEnums(walk: Walk, symbol: ts.Symbol | undefined): boolean {
  const found = enumsOf(symbol);
  for (const declaration of found) {
    if (isOurs(walk.program, declaration)) walk.enums.add(declaration);
  }
  return found.length > 0;
}

function isOwned(walk: Walk, type: ts.ObjectType): boolean {
  return (type.getSymbol()?.declarations ?? []).some((declaration) =>
    isOurs(walk.program, declaration),
  );
}

function signatureTypes(walk: Walk, signature: ts.Signature): readonly ts.Type[] {
  return [
    ...(signature.getTypeParameters() ?? []),
    ...signature.getParameters().map((parameter) => walk.checker.getTypeOfSymbol(parameter)),
    walk.checker.getReturnTypeOfSignature(signature),
  ];
}

function membersOf(walk: Walk, type: ts.ObjectType): readonly ts.Type[] {
  const signatures = [...type.getCallSignatures(), ...type.getConstructSignatures()];
  return [
    ...walk.checker
      .getPropertiesOfType(type)
      .filter(isPublicMember)
      .map((property) => walk.checker.getTypeOfSymbol(property)),
    ...signatures.flatMap((signature) => signatureTypes(walk, signature)),
    ...walk.checker.getIndexInfosOfType(type).map((info) => info.type),
  ];
}

function objectChildren(walk: Walk, type: ts.ObjectType): readonly ts.Type[] {
  const written = isReference(type) ? walk.checker.getTypeArguments(type) : [];
  return isOwned(walk, type) ? [...written, ...membersOf(walk, type)] : written;
}

function childrenOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (type.isUnionOrIntersection()) return type.types;
  if (type.isTypeParameter()) {
    const constraint = type.getConstraint();
    return constraint === undefined ? [] : [constraint];
  }
  return isObjectType(type) ? objectChildren(walk, type) : [];
}

function visit(walk: Walk, type: ts.Type): void {
  if (walk.seen.has(type)) return;
  walk.seen.add(type);
  if (noteEnums(walk, type.getSymbol())) return;
  for (const child of [...(type.aliasTypeArguments ?? []), ...childrenOf(walk, type)]) {
    visit(walk, child);
  }
}

function reachedBy(program: ts.Program, target: ts.Symbol): readonly ts.EnumDeclaration[] {
  const checker = program.getTypeChecker();
  const walk: Walk = { program, checker, seen: new Set(), enums: new Set() };
  noteEnums(walk, target);
  visit(walk, checker.getDeclaredTypeOfSymbol(target));
  visit(walk, checker.getTypeOfSymbol(target));
  return [...walk.enums];
}

function toFinding(
  root: string,
  entry: ApiEntry,
  exportName: string,
  declaration: ts.EnumDeclaration,
): ApiFinding {
  const source = declaration.getSourceFile();
  const { text: name } = declaration.name;
  return {
    rule: NO_ENUM_RULE,
    packageName: entry.packageName,
    subpath: entry.subpath,
    exportName,
    file: relativeFile(root, source.fileName),
    line: source.getLineAndCharacterOfPosition(declaration.getStart(source)).line + 1,
    name,
    message: noEnumMessage(name),
  };
}

function candidatesOf(api: PublicApi, entry: ApiEntry): readonly Candidate[] {
  return entryExports(api.program, entry)
    .toSorted((left, right) => compareText(left.name, right.name))
    .flatMap((exported) =>
      reachedBy(api.program, exported.target).map((declaration) => ({
        declaration,
        finding: toFinding(api.root, entry, exported.name, declaration),
      })),
    );
}

function findingsOf(api: PublicApi): readonly ApiFinding[] {
  const mirrored = mirroredDeclarations(api);
  const bound = new Map<ts.EnumDeclaration, ApiFinding>();
  for (const { declaration, finding } of api.entries.flatMap((entry) => candidatesOf(api, entry))) {
    if (!bound.has(declaration) && !isExempt(finding, mirrored)) bound.set(declaration, finding);
  }
  return [...bound.values()];
}

export const noEnum: ApiRule = Object.freeze({
  id: NO_ENUM_RULE,
  check: findingsOf,
});
