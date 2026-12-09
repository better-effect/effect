import ts from 'typescript';
import { nameOfDeclaration } from '../airlocks/ts-nodes.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api-model.ts';
import { entryExports, relativeFile } from '../lint-api-symbols.ts';
import type { EntryExport } from '../lint-api-symbols.ts';
import { genericTypes, mappedTemplate } from './bytes-generic-forms.ts';
import { isPublicMember, noteAliases, originOf, writtenType } from './bytes-walk.ts';
import type { Direction, Spot, Walk } from './bytes-walk.ts';

export const BYTES_ARE_UINT8ARRAY_RULE = 'bytes-are-uint8array';

export const LIBRARY_BINARIES: readonly string[] = Object.freeze([
  'ArrayBuffer',
  'SharedArrayBuffer',
  'DataView',
]);

export const NODE_BINARIES: readonly string[] = Object.freeze(['Buffer']);

export const TYPED_ARRAYS: readonly string[] = Object.freeze([
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float16Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
]);

export const CONSUMER_SLOTS: Readonly<Record<string, number>> = Object.freeze({
  WritableStream: 0,
  WritableStreamDefaultWriter: 0,
  UnderlyingSink: 0,
  QueuingStrategy: 0,
  TransformStream: 0,
  Transformer: 0,
  ReadableStreamDefaultController: 0,
  TransformStreamDefaultController: 0,
  Generator: 2,
  AsyncGenerator: 2,
  Iterator: 2,
  AsyncIterator: 2,
  IterableIterator: 2,
  AsyncIterableIterator: 2,
  IteratorObject: 2,
  AsyncIteratorObject: 2,
});

export const MAX_NESTED_INSTANCES = 5;

const ANONYMOUS_PREFIX = '__';

interface Foreign {
  readonly name: string;
  readonly types: readonly ts.Type[];
}

interface Root {
  readonly entry: ApiEntry;
  readonly exported: EntryExport;
}

function isObjectType(type: ts.Type): type is ts.ObjectType {
  return (type.flags & ts.TypeFlags.Object) !== 0;
}

function isReference(type: ts.Type): type is ts.TypeReference {
  return isObjectType(type) && (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

function flipped(direction: Direction): Direction {
  return direction === 'out' ? 'in' : 'out';
}

function binaryName(walk: Walk, type: ts.Type): string | undefined {
  const symbol = type.getSymbol();
  const name = symbol?.getName();
  if (name === undefined) return undefined;
  const origin = originOf(walk, symbol);
  const library = origin === 'library' && LIBRARY_BINARIES.includes(name);
  return library || (origin === 'node' && NODE_BINARIES.includes(name)) ? name : undefined;
}

function record(walk: Walk, spot: Spot, binary: string): void {
  if (spot.direction !== 'out') return;
  const key = JSON.stringify([spot.file, spot.line, spot.name]);
  const place = walk.places.get(key) ?? { spot, binaries: new Set<string>() };
  place.binaries.add(binary);
  walk.places.set(key, place);
}

function firstVisit(walk: Walk, type: ts.Type, spot: Spot): boolean {
  const key = JSON.stringify([spot.direction, spot.name, spot.file, spot.line]);
  const seen = walk.visited.get(type) ?? new Set<string>();
  walk.visited.set(type, seen);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

function walkType(walk: Walk, type: ts.Type, spot: Spot): void {
  const binary = binaryName(walk, type);
  if (binary !== undefined) {
    record(walk, spot, binary);
  } else if (type.isUnionOrIntersection()) {
    walkEach(walk, type.types, spot);
  } else if ((type.flags & ts.TypeFlags.Instantiable) !== 0) {
    if (firstVisit(walk, type, spot)) walkEach(walk, genericTypes(walk, type), spot);
  } else if (isObjectType(type) && firstVisit(walk, type, spot)) {
    walkObject(walk, type, spot);
  }
}

function walkEach(walk: Walk, types: readonly ts.Type[], spot: Spot): void {
  for (const type of types) walkType(walk, type, spot);
}

function referenceArguments(walk: Walk, type: ts.Type): readonly ts.Type[] {
  return isReference(type) ? walk.checker.getTypeArguments(type) : [];
}

function foreignOf(walk: Walk, type: ts.ObjectType): Foreign | undefined {
  const alias = type.aliasSymbol;
  if (alias !== undefined && originOf(walk, alias) !== 'own') {
    return { name: alias.getName(), types: type.aliasTypeArguments ?? [] };
  }
  if (walk.checker.isTupleType(type)) return { name: '', types: referenceArguments(walk, type) };
  const symbol = type.getSymbol();
  if (symbol === undefined || originOf(walk, symbol) === 'own') return undefined;
  const name = symbol.getName();
  if (alias !== undefined && name.startsWith(ANONYMOUS_PREFIX)) return undefined;
  return { name, types: referenceArguments(walk, type) };
}

function walkArguments(walk: Walk, { name, types }: Foreign, spot: Spot): void {
  const slot = Object.hasOwn(CONSUMER_SLOTS, name) ? CONSUMER_SLOTS[name] : undefined;
  const consumer: Spot = {
    ...spot,
    direction: flipped(spot.direction),
    position: 'consumer type argument',
  };
  for (const [index, type] of types.entries()) {
    walkType(walk, type, index === slot ? consumer : spot);
  }
}

function isTypedArray(walk: Walk, type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (symbol === undefined || !TYPED_ARRAYS.includes(symbol.getName())) return false;
  return originOf(walk, symbol) === 'library';
}

function walkObject(walk: Walk, type: ts.ObjectType, spot: Spot): void {
  if (isTypedArray(walk, type)) return;
  const foreign = foreignOf(walk, type);
  if (foreign === undefined) open(walk, type, spot);
  else walkArguments(walk, foreign, spot);
}

function isExpanding(walk: Walk, type: ts.Type): boolean {
  const declaration = type.getSymbol()?.declarations?.[0];
  if (declaration === undefined) return false;
  const nested = walk.opened.filter(
    (entry) => entry.type.getSymbol()?.declarations?.[0] === declaration,
  );
  return nested.length >= MAX_NESTED_INSTANCES;
}

function open(walk: Walk, type: ts.ObjectType, spot: Spot): void {
  const { direction } = spot;
  if (walk.opened.some((entry) => entry.type === type && entry.direction === direction)) return;
  if (isExpanding(walk, type)) {
    const carried = [...(type.aliasTypeArguments ?? []), ...referenceArguments(walk, type)];
    walkArguments(walk, { name: '', types: carried }, spot);
    return;
  }
  for (const symbol of [type.getSymbol(), type.aliasSymbol]) {
    if (symbol !== undefined) walk.reached.add(symbol);
  }
  walk.opened.push({ type, direction });
  walkMembers(walk, type, spot);
  walk.opened.pop();
}

function walkMembers(walk: Walk, type: ts.ObjectType, spot: Spot): void {
  for (const signature of [...type.getCallSignatures(), ...type.getConstructSignatures()]) {
    walkSignature(walk, signature, spot);
  }
  const properties = walk.checker.getPropertiesOfType(type);
  const shown = properties.filter(
    (property) => isPublicMember(property) && originOf(walk, property) === 'own',
  );
  for (const property of shown) {
    walkMember(walk, { owner: type, property }, spot);
  }
  const indexes = walk.checker.getIndexInfosOfType(type);
  for (const info of indexes) {
    noteAliases(walk, writtenType(info.declaration));
    walkType(walk, info.type, spot);
  }
  if (properties.length === 0 && indexes.length === 0) {
    walkEach(walk, mappedTemplate(walk, type), spot);
  }
}

function walkSignature(walk: Walk, signature: ts.Signature, spot: Spot): void {
  const taken: Spot = {
    ...spot,
    direction: flipped(spot.direction),
    position: 'callback parameter',
  };
  for (const parameter of signature.getParameters()) {
    noteAliases(walk, writtenType(parameter.valueDeclaration));
    walkType(walk, walk.checker.getTypeOfSymbol(parameter), taken);
  }
  noteAliases(walk, writtenType(signature.getDeclaration()));
  walkType(walk, signature.getReturnType(), { ...spot, position: 'return' });
}

function placeOf(walk: Walk, declaration: ts.Declaration): Pick<Spot, 'file' | 'line'> {
  const source = declaration.getSourceFile();
  const start = (nameOfDeclaration(declaration) ?? declaration).getStart(source);
  return {
    file: relativeFile(walk.root, source.fileName),
    line: source.getLineAndCharacterOfPosition(start).line + 1,
  };
}

function ownerName(owner: ts.Type): string | undefined {
  const name = (owner.aliasSymbol ?? owner.getSymbol())?.getName();
  return name === undefined || name.startsWith(ANONYMOUS_PREFIX) ? undefined : name;
}

function walkMember(
  walk: Walk,
  { owner, property }: { readonly owner: ts.Type; readonly property: ts.Symbol },
  spot: Spot,
): void {
  const declaration = property.valueDeclaration ?? property.declarations?.[0];
  noteAliases(walk, writtenType(declaration));
  walkType(walk, walk.checker.getTypeOfSymbol(property), {
    ...spot,
    ...(declaration === undefined ? {} : placeOf(walk, declaration)),
    name: `${ownerName(owner) ?? spot.name}.${property.getName()}`,
    position: 'property',
  });
}

function walkRoot(walk: Walk, { entry, exported }: Root, type: ts.Type): void {
  const { target, name } = exported;
  const declaration = target.valueDeclaration ?? target.declarations?.[0];
  if (declaration === undefined) return;
  noteAliases(walk, writtenType(declaration));
  walkType(walk, type, {
    ...placeOf(walk, declaration),
    direction: 'out',
    position: 'value',
    name,
    exportName: name,
    packageName: entry.packageName,
    subpath: entry.subpath,
  });
}

function walkExports(api: PublicApi): { readonly walk: Walk; readonly roots: readonly string[] } {
  const walk: Walk = {
    root: api.root,
    program: api.program,
    checker: api.program.getTypeChecker(),
    visited: new Map(),
    opened: [],
    places: new Map(),
    reached: new Set(),
  };
  const listed = api.entries.flatMap((entry) =>
    entryExports(api.program, entry).map((exported) => ({ entry, exported })),
  );
  const roots: string[] = [];
  for (const root of listed) {
    const { target, value, name } = root.exported;
    if (!value || (target.flags & ts.SymbolFlags.Value) === 0) continue;
    roots.push(name);
    walkRoot(walk, root, walk.checker.getTypeOfSymbol(target));
  }
  for (const root of listed) {
    const { target, name } = root.exported;
    if ((target.flags & ts.SymbolFlags.Type) === 0 || walk.reached.has(target)) continue;
    roots.push(name);
    walkRoot(walk, root, walk.checker.getDeclaredTypeOfSymbol(target));
  }
  return { walk, roots };
}

export function outputRoots(api: PublicApi): readonly string[] {
  return walkExports(api).roots;
}

function check(api: PublicApi): readonly ApiFinding[] {
  return [...walkExports(api).walk.places.values()].map(({ spot, binaries }) => ({
    rule: BYTES_ARE_UINT8ARRAY_RULE,
    packageName: spot.packageName,
    subpath: spot.subpath,
    exportName: spot.exportName,
    file: spot.file,
    line: spot.line,
    name: spot.name,
    message: `gives out ${[...binaries].join(' and ')} (${spot.position}): binary output is a Uint8Array; give out a Uint8Array view of the bytes instead (PC-032)`,
  }));
}

export const bytesAreUint8Array: ApiRule = Object.freeze({ id: BYTES_ARE_UINT8ARRAY_RULE, check });
