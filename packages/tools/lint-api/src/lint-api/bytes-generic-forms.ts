import ts from 'typescript';
import { isPublicMember, noteAliases, originOf, writtenType } from './bytes-walk.ts';
import type { Walk } from './bytes-walk.ts';

const LITERAL_KEYS =
  ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.UniqueESSymbol;

const MAX_PLACEHOLDERS = 3;

const MAX_WITNESSES = 256;

const STRING_FILLS: readonly string[] = Object.freeze(['', 'x']);

const NUMBER_FILLS: readonly string[] = Object.freeze(['0', '1']);

const BIGINT_FILLS: readonly string[] = Object.freeze(['0']);

const MAX_KEY_STATES = 4000;

const SAMPLE_LETTERS: readonly string[] = Object.freeze(['0', '1', 'x', 'X', '_']);

const NUMBER_START = Object.freeze(
  /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d*)?(?:e[+-]?\d*)?|0x[\da-f]*|0b[01]*|0o[0-7]*)$/i,
);

const BIGINT_START = Object.freeze(/^-?(?:(?:0|[1-9]\d*)?|0x[\da-f]*|0b[01]*|0o[0-7]*)$/i);

const BIGINT_TEXT = Object.freeze(/^-?(?:\d+|0[box][\da-f]+)$/i);

const PREFIXED_DIGITS = Object.freeze(/^(?<prefix>\s*-?0[box])[\da-f]+/i);

interface KeyPattern {
  readonly texts: readonly string[];
  readonly fills: readonly ts.Type[];
}

interface KeyPlace {
  readonly segment: number;
  readonly before: string;
  readonly seen: string;
}

interface KeyState {
  readonly key: string;
  readonly places: readonly (KeyPlace | undefined)[];
}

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
  const written = ts.getNameOfDeclaration(declaration);
  if (written !== undefined && ts.isComputedPropertyName(written)) {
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

function isTemplate(type: ts.Type): type is ts.TemplateLiteralType {
  return (type.flags & ts.TypeFlags.TemplateLiteral) !== 0;
}

function isNumericTemplate(type: ts.Type): boolean {
  if (!isTemplate(type) || type.types.length !== 1) return false;
  const bare = type.texts.every((text) => text === '');
  return bare && type.types.every(({ flags }) => (flags & ts.TypeFlags.Number) !== 0);
}

function readsAsNumber(member: ts.Type, info: ts.IndexInfo): boolean {
  return (info.keyType.flags & ts.TypeFlags.Number) !== 0 && isNumericTemplate(member);
}

function appliesToKey(checker: ts.TypeChecker, member: ts.Type, info: ts.IndexInfo): boolean {
  if (readsAsNumber(member, info)) return true;
  if (checker.isTypeAssignableTo(member, info.keyType)) return true;
  if (checker.isTypeAssignableTo(info.keyType, member)) return true;
  const numberKey = (member.flags & ts.TypeFlags.NumberLike) !== 0;
  return numberKey && (info.keyType.flags & ts.TypeFlags.String) !== 0;
}

function isPlainString(info: ts.IndexInfo): boolean {
  return (info.keyType.flags & ts.TypeFlags.String) !== 0;
}

function yieldsTo(
  checker: ts.TypeChecker,
  member: ts.Type,
  info: ts.IndexInfo,
  other: ts.IndexInfo,
): boolean {
  if (checker.isTypeAssignableTo(member, other.keyType)) {
    return isPlainString(info) || (readsAsNumber(member, info) && !isPlainString(other));
  }
  return isPlainString(info) && readsAsNumber(member, other);
}

function decisive(
  checker: ts.TypeChecker,
  member: ts.Type,
  applicable: readonly ts.IndexInfo[],
): readonly ts.IndexInfo[] {
  return applicable.filter(
    (info) => !applicable.some((other) => other !== info && yieldsTo(checker, member, info, other)),
  );
}

function borrowedFrom(other: ts.Type): readonly string[] {
  if (!isTemplate(other)) return [];
  const written = other.texts.filter((text) => text !== '');
  return [...new Set([other.texts.join(''), ...written])];
}

function fillsOf(placeholder: ts.Type, borrowed: readonly string[]): readonly string[] {
  if ((placeholder.flags & ts.TypeFlags.String) !== 0) return [...STRING_FILLS, ...borrowed];
  if ((placeholder.flags & ts.TypeFlags.Number) !== 0) return NUMBER_FILLS;
  if ((placeholder.flags & ts.TypeFlags.BigInt) !== 0) return BIGINT_FILLS;
  return [];
}

function candidatesOf(base: ts.TemplateLiteralType, other: ts.Type): readonly string[] {
  if (base.types.length > MAX_PLACEHOLDERS) return [];
  const borrowed = borrowedFrom(other);
  const [head = '', ...tails] = base.texts;
  let words: readonly string[] = [head];
  for (const [index, placeholder] of base.types.entries()) {
    const fills = fillsOf(placeholder, borrowed);
    words = words.flatMap((word) => fills.map((fill) => `${word}${fill}${tails[index] ?? ''}`));
  }
  return words.slice(0, MAX_WITNESSES);
}

function sharedKeys(checker: ts.TypeChecker, member: ts.Type, keyType: ts.Type): readonly string[] {
  const pairs = partsOf(member).flatMap((left) =>
    partsOf(keyType).map((right) => [left, right] as const),
  );
  const candidates = pairs.flatMap(([left, right]) => [
    ...(isTemplate(left) ? candidatesOf(left, right) : []),
    ...(isTemplate(right) ? candidatesOf(right, left) : []),
  ]);
  return [...new Set(candidates)].filter((candidate) => {
    const literal = checker.getStringLiteralType(candidate);
    return (
      checker.isTypeAssignableTo(literal, member) && checker.isTypeAssignableTo(literal, keyType)
    );
  });
}

function patternOf(type: ts.Type): KeyPattern | undefined {
  if (isTemplate(type)) return { texts: type.texts, fills: type.types };
  const mapped = (type.flags & ts.TypeFlags.StringMapping) !== 0;
  return mapped ? { texts: ['', ''], fills: [type] } : undefined;
}

function isFreeText(fill: ts.Type): boolean {
  return (fill.flags & (ts.TypeFlags.String | ts.TypeFlags.Any)) !== 0;
}

function fits(checker: ts.TypeChecker, fill: ts.Type | undefined, text: string): boolean {
  if (fill === undefined) return text === '';
  if (isFreeText(fill)) return true;
  if ((fill.flags & ts.TypeFlags.Number) !== 0) return text !== '' && Number.isFinite(Number(text));
  if ((fill.flags & ts.TypeFlags.BigInt) !== 0) return BIGINT_TEXT.test(text);
  return checker.isTypeAssignableTo(checker.getStringLiteralType(text), fill);
}

function shortened(text: string): string {
  return text
    .replace(PREFIXED_DIGITS, '$<prefix>1')
    .replaceAll(/\d{2,}|[2-9]/g, '1')
    .replaceAll(/\s+/g, ' ');
}

function grown(
  checker: ts.TypeChecker,
  fill: ts.Type | undefined,
  text: string,
): string | undefined {
  if (fill === undefined) return text === '' ? text : undefined;
  if (isFreeText(fill)) return '';
  if ((fill.flags & ts.TypeFlags.Number) !== 0) {
    return NUMBER_START.test(text.trim()) ? shortened(text) : undefined;
  }
  if ((fill.flags & ts.TypeFlags.BigInt) !== 0) {
    return BIGINT_START.test(text) ? shortened(text) : undefined;
  }
  return fits(checker, fill, text) ? text.slice(0, 1) : undefined;
}

function overlapOf(read: string, written: string): string {
  const endings = Array.from({ length: read.length }, (_, index) => read.slice(index));
  return endings.find((ending) => written.startsWith(ending)) ?? '';
}

function startOf({ texts }: KeyPattern): KeyPlace {
  const segment = texts.length > 1 && texts[0] === '' ? 1 : 0;
  return { segment, before: '', seen: '' };
}

function placeAfter(
  checker: ts.TypeChecker,
  { texts, fills }: KeyPattern,
  place: KeyPlace | undefined,
  letter: string,
): KeyPlace | undefined {
  if (place === undefined) return undefined;
  const { segment } = place;
  const written = texts[segment] ?? '';
  const fill = fills[segment - 1];
  const read = `${place.seen}${letter}`;
  const seen = overlapOf(read, written);
  const passed = read.slice(0, read.length - seen.length);
  const before = grown(checker, fill, `${place.before}${passed}`);
  if (before === undefined) return undefined;
  if (segment === texts.length - 1 || seen !== written) return { segment, before, seen };
  return fits(checker, fill, before) ? { segment: segment + 1, before: '', seen: '' } : undefined;
}

function isComplete(
  checker: ts.TypeChecker,
  { texts, fills }: KeyPattern,
  place: KeyPlace | undefined,
): boolean {
  if (place?.segment !== texts.length - 1) return false;
  return place.seen === texts.at(-1) && fits(checker, fills.at(-1), place.before);
}

function isNumericName(key: string): boolean {
  return String(Number(key)) === key;
}

function sharesKey(
  checker: ts.TypeChecker,
  shared: readonly KeyPattern[],
  taken: readonly KeyPattern[],
  proves: (key: string) => boolean,
): boolean {
  const patterns = [...shared, ...taken];
  const text = patterns.flatMap(({ texts }) => texts).join('');
  const written = Array.from({ length: text.length }, (_, index) => text.charAt(index));
  const letters = new Set([...SAMPLE_LETTERS, ...written]);
  const states: KeyState[] = [{ key: '', places: patterns.map(startOf) }];
  const marks = new Set<string>();
  for (const { key, places } of states) {
    const ends = patterns.map((pattern, index) => isComplete(checker, pattern, places[index]));
    const alone = ends.every((end, index) => end === index < shared.length);
    if (alone && proves(key)) return true;
    if (states.length > MAX_KEY_STATES) return false;
    for (const letter of letters) {
      const next = `${key}${letter}`;
      const moved = patterns.map((pattern, index) =>
        placeAfter(checker, pattern, places[index], letter),
      );
      const mark = JSON.stringify([isNumericName(next), moved]);
      if (marks.has(mark) || moved.slice(0, shared.length).includes(undefined)) continue;
      marks.add(mark);
      states.push({ key: next, places: moved });
    }
  }
  return false;
}

function takesKey(checker: ts.TypeChecker, keyType: ts.Type, key: string): boolean {
  if (checker.isTypeAssignableTo(checker.getStringLiteralType(key), keyType)) return true;
  return (keyType.flags & ts.TypeFlags.Number) !== 0 && isNumericName(key);
}

function reachesAlone(
  checker: ts.TypeChecker,
  object: ts.Type,
  info: ts.IndexInfo,
  member: ts.Type,
): boolean {
  const others = checker
    .getIndexInfosOfType(object)
    .filter((other) => other !== info && (other.keyType.flags & ts.TypeFlags.String) === 0);
  const reaches = (key: string): boolean =>
    checker.getPropertyOfType(object, key) === undefined &&
    others.every((other) => !takesKey(checker, other.keyType, key));
  if (sharedKeys(checker, member, info.keyType).some((key) => reaches(key))) return true;
  const left = patternOf(member);
  const right = patternOf(info.keyType);
  if (left === undefined || right === undefined) return false;
  const isShared = (key: string): boolean =>
    takesKey(checker, member, key) && takesKey(checker, info.keyType, key);
  const names = checker.getPropertiesOfType(object).map((property) => property.getName());
  const named = names.filter(isShared).map((name) => ({ texts: [name], fills: [] }));
  const rivals = others.flatMap((other) => patternOf(other.keyType) ?? []);
  const proves = (key: string): boolean => isShared(key) && reaches(key);
  return [[], [...named, ...rivals]].some((taken) =>
    sharesKey(checker, [left, right], taken, proves),
  );
}

function signatureValues(walk: Walk, object: ts.Type, member: ts.Type): readonly ts.Type[] {
  const infos = walk.checker.getIndexInfosOfType(object);
  const applicable = infos.filter((info) => appliesToKey(walk.checker, member, info));
  const [only, ...rest] = decisive(walk.checker, member, applicable);
  const alone = only !== undefined && rest.length === 0 ? [only] : [];
  const overlapping = infos.filter(
    (info) => !alone.includes(info) && reachesAlone(walk.checker, object, info, member),
  );
  return [...alone, ...overlapping].map((info) => {
    noteAliases(walk, writtenType(info.declaration));
    return info.type;
  });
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
  const template = (type.getSymbol()?.declarations ?? []).find(ts.isMappedTypeNode)?.type;
  if (template === undefined) return [];
  noteAliases(walk, template);
  return [walk.checker.getTypeFromTypeNode(template), ...(type.aliasTypeArguments ?? [])];
}
