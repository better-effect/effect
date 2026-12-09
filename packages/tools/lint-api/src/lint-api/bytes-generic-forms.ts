import ts from 'typescript';
import {
  isComputedPropertyName,
  isMappedTypeNode,
  nameOfDeclaration,
} from '../airlocks/ts-nodes.ts';
import { isPublicMember, noteAliases, originOf, writtenType } from './bytes-walk.ts';
import type { Walk } from './bytes-walk.ts';

const LITERAL_KEYS =
  ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.UniqueESSymbol;

function isConditional(type: ts.Type): type is ts.ConditionalType {
  return (type.flags & ts.TypeFlags.Conditional) !== 0;
}

function isIndexedAccess(type: ts.Type): type is ts.IndexedAccessType {
  return (type.flags & ts.TypeFlags.IndexedAccess) !== 0;
}

function isGeneric(type: ts.Type): boolean {
  return (type.flags & ts.TypeFlags.Instantiable) !== 0;
}

function present(types: readonly (ts.Type | undefined)[]): readonly ts.Type[] {
  return types.filter((type): type is ts.Type => type !== undefined);
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

function noteParameter(walk: Walk, type: ts.Type): void {
  for (const declaration of type.getSymbol()?.declarations ?? []) {
    noteAliases(walk, writtenType(declaration, 'constraint'));
    noteAliases(walk, writtenType(declaration, 'default'));
  }
}

function boundsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  noteParameter(walk, type);
  return present([walk.checker.getBaseConstraintOfType(type), type.getDefault()]);
}

function branchesOf(walk: Walk, type: ts.ConditionalType): readonly ts.Type[] {
  const { node } = type.root;
  const written = [node.trueType, node.falseType];
  for (const branch of written) noteAliases(walk, branch);
  const branches = written.map((branch) => walk.checker.getTypeFromTypeNode(branch));
  const utility = walk.program.isSourceFileDefaultLibrary(node.getSourceFile());
  return utility ? [...branches, type.checkType] : branches;
}

function propertyKeys(
  checker: ts.TypeChecker,
  property: ts.Symbol,
): readonly ts.Type[] | undefined {
  const declaration = property.declarations?.[0];
  if (declaration === undefined) return undefined;
  const written = nameOfDeclaration(declaration);
  if (written !== undefined && isComputedPropertyName(written)) {
    return [checker.getTypeAtLocation(written.expression)];
  }
  const name = property.getName();
  const numeric = String(Number(name)) === name ? [checker.getNumberLiteralType(Number(name))] : [];
  return [checker.getStringLiteralType(name), ...numeric];
}

function admits(checker: ts.TypeChecker, member: ts.Type, property: ts.Symbol): boolean {
  const keys = propertyKeys(checker, property);
  return keys === undefined || keys.some((key) => checker.isTypeAssignableTo(key, member));
}

function appliesToKey(checker: ts.TypeChecker, member: ts.Type, info: ts.IndexInfo): boolean {
  if (checker.isTypeAssignableTo(member, info.keyType)) return true;
  if (checker.isTypeAssignableTo(info.keyType, member)) return true;
  const numberKey = (member.flags & ts.TypeFlags.NumberLike) !== 0;
  return numberKey && (info.keyType.flags & ts.TypeFlags.String) !== 0;
}

function signatureValues(walk: Walk, object: ts.Type, member: ts.Type): readonly ts.Type[] {
  const applicable = walk.checker
    .getIndexInfosOfType(object)
    .filter((info) => appliesToKey(walk.checker, member, info));
  const [only] = applicable;
  if (only === undefined || applicable.length !== 1) return [];
  noteAliases(walk, writtenType(only.declaration));
  return [only.type];
}

function admitted(walk: Walk, object: ts.Type, member: ts.Type): readonly ts.Symbol[] {
  if (originOf(walk, object.aliasSymbol ?? object.getSymbol()) !== 'own') return [];
  return walk.checker
    .getPropertiesOfType(object)
    .filter(isPublicMember)
    .filter((property) => admits(walk.checker, member, property));
}

function selected(walk: Walk, object: ts.Type, member: ts.Type): readonly ts.Type[] {
  const properties = admitted(walk, object, member);
  for (const property of properties) noteAliases(walk, writtenType(property.declarations?.[0]));
  const values = properties.map((property) => walk.checker.getTypeOfSymbol(property));
  if ((member.flags & LITERAL_KEYS) !== 0 && properties.length > 0) return values;
  return [...values, ...signatureValues(walk, object, member)];
}

function objectsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  const found = isGeneric(type) ? boundsOf(walk, type) : [type];
  return found.flatMap(partsOf);
}

function keyMembersOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (!isGeneric(type)) return partsOf(type);
  noteParameter(walk, type);
  const bounds = present([
    walk.checker.getBaseConstraintOfType(type),
    walk.checker.getDefaultFromTypeParameter(type),
  ]);
  return [...new Set(bounds.flatMap(partsOf))];
}

function indexedTypes(walk: Walk, type: ts.IndexedAccessType): readonly ts.Type[] {
  const members = keyMembersOf(walk, type.indexType);
  return objectsOf(walk, type.objectType).flatMap((object) =>
    members.flatMap((member) => selected(walk, object, member)),
  );
}

export function genericTypes(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (isIndexedAccess(type)) return indexedTypes(walk, type);
  const bounds = boundsOf(walk, type);
  return isConditional(type) ? [...bounds, ...branchesOf(walk, type)] : bounds;
}

export function mappedTemplate(walk: Walk, type: ts.Type): readonly ts.Type[] {
  const template = (type.getSymbol()?.declarations ?? []).find(isMappedTypeNode)?.type;
  if (template === undefined) return [];
  noteAliases(walk, template);
  return [walk.checker.getTypeFromTypeNode(template), ...(type.aliasTypeArguments ?? [])];
}
