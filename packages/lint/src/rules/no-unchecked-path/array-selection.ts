import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf } from '../../kit/node-guards.ts';
import { aliasOf, bare, constantOf, memberName, staticKey } from './user-sources.ts';
import type { FileReading } from './user-sources.ts';

export interface Span {
  readonly from: number;
  readonly to: number;
}

export interface Position {
  readonly at: number;
}

export type Selector = string | Span | Position | undefined;

export type Keys = readonly Selector[];

export const NO_KEYS: Keys = Object.freeze([]);

const ENTRY_METHOD = 'at';

const SLICE_METHOD = 'slice';

const INDEX = Object.freeze(/^-?(?:0|[1-9]\d*)$/u);

export function isSpan(key: Selector): key is Span {
  return typeof key === 'object' && 'from' in key;
}

function isPosition(key: Selector): key is Position {
  return typeof key === 'object' && 'at' in key;
}

function isIndex(key: unknown): key is `${number}` {
  return typeof key === 'string' && INDEX.test(key);
}

export function positionOf(key: Selector): number | undefined {
  if (isPosition(key)) return key.at;
  return isIndex(key) ? Number(key) : undefined;
}

export function indexKey(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'Identifier') return staticKey(target);
  const constant = constantOf(reading, target);
  if (constant === undefined || constant.declarator['id'] !== constant.name) return undefined;
  const key = staticKey(constant.declarator['init']);
  return isIndex(key) ? key : undefined;
}

export function argumentIndex(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'UnaryExpression' || target['operator'] !== '-') {
    return indexKey(reading, target);
  }
  const size = indexKey(reading, target['argument']);
  return size === undefined ? undefined : `-${size}`;
}

function boundOf(reading: FileReading, node: unknown, omitted: number): number | undefined {
  if (node === undefined) return omitted;
  const index = argumentIndex(reading, node);
  return isIndex(index) ? Number(index) : undefined;
}

export function selectionOf(reading: FileReading, call: NodeRecord, keys: Keys): Keys {
  const callee = bare(call['callee']);
  const method = callee === undefined ? undefined : memberName(callee);
  const [first, second] = listOf(call['arguments']);
  if (method === ENTRY_METHOD) {
    const index = argumentIndex(reading, first);
    return [isIndex(index) ? { at: Number(index) } : undefined, ...keys];
  }
  if (method !== SLICE_METHOD) return NO_KEYS;
  const from = boundOf(reading, first, 0);
  const to = boundOf(reading, second, Number.POSITIVE_INFINITY);
  return from === undefined || to === undefined ? NO_KEYS : [{ from, to }, ...keys];
}

interface ArrayPart {
  readonly element: unknown;
  readonly shape: ArrayShape | undefined;
  readonly isUnknownSpread: boolean;
  readonly low: number;
  readonly high: number;
}

export interface ArrayShape {
  readonly parts: readonly ArrayPart[];
  readonly low: number;
  readonly high: number;
}

interface Building {
  readonly reading: FileReading;
  readonly cache: Map<NodeRecord, ArrayShape>;
  readonly active: Set<NodeRecord>;
}

function partOf(building: Building, element: unknown): ArrayPart {
  if (!isRecord(element) || element['type'] !== 'SpreadElement') {
    return { element, shape: undefined, isUnknownSpread: false, low: 1, high: 1 };
  }
  const spread = element['argument'];
  const inner = aliasOf(building.reading, spread);
  const shape =
    inner?.['type'] !== 'ArrayExpression' || building.active.has(inner)
      ? undefined
      : builtShape(building, inner);
  return shape === undefined
    ? {
        element: spread,
        shape,
        isUnknownSpread: true,
        low: 0,
        high: Number.POSITIVE_INFINITY,
      }
    : { element: spread, shape, isUnknownSpread: false, low: shape.low, high: shape.high };
}

function builtShape(building: Building, array: NodeRecord): ArrayShape {
  const known = building.cache.get(array);
  if (known !== undefined) return known;
  building.active.add(array);
  const parts: ArrayPart[] = [];
  let low = 0;
  let high = 0;
  for (const element of listOf(array['elements'])) {
    const part = partOf(building, element);
    parts.push(part);
    low += part.low;
    high += part.high;
  }
  building.active.delete(array);
  const shape = { parts, low, high };
  building.cache.set(array, shape);
  return shape;
}

export function arrayShapeOf(reading: FileReading, array: NodeRecord): ArrayShape {
  return builtShape({ reading, cache: new Map(), active: new Set() }, array);
}

export interface Selection {
  readonly spans: readonly Span[];
  readonly hasKey: boolean;
  readonly key: Selector;
  readonly rest: Keys;
}

export function splitSelection(keys: Keys): Selection {
  const spans: Span[] = [];
  let key = keys[spans.length];
  while (isSpan(key)) {
    spans.push(key);
    key = keys[spans.length];
  }
  return { spans, hasKey: spans.length < keys.length, key, rest: keys.slice(spans.length + 1) };
}

interface Range {
  readonly low: number;
  readonly high: number;
}

interface Place {
  readonly before: Range;
  readonly after: Range;
}

function clipped(range: Range, low: number, high: number): Range | undefined {
  const next = { low: Math.max(range.low, low), high: Math.min(range.high, high) };
  return next.low <= next.high ? next : undefined;
}

function shifted({ low, high }: Range, by: number): Range {
  return { low: low - by, high: high - by };
}

function boundedBy({ low, high }: Range, end: number, other: Range): Range {
  return { low: Math.min(low, end - other.high), high: Math.min(high, end - other.low) };
}

function slicedPlace(place: Place, { from, to }: Span): Place | undefined {
  const before = clipped(
    place.before,
    Math.max(from, 0),
    to < 0 ? Number.POSITIVE_INFINITY : to - 1,
  );
  const after = clipped(
    place.after,
    to < 0 ? -to : 0,
    from < 0 ? -from - 1 : Number.POSITIVE_INFINITY,
  );
  if (before === undefined || after === undefined) return undefined;
  return {
    before: from < 0 ? boundedBy(before, -from - 1, after) : shifted(before, from),
    after: to < 0 ? shifted(after, -to) : boundedBy(after, to - 1, before),
  };
}

function isSelected(place: Place, spans: readonly Span[], position: number | undefined): boolean {
  let current: Place = place;
  for (const span of spans) {
    const next = slicedPlace(current, span);
    if (next === undefined) return false;
    current = next;
  }
  if (position === undefined) return true;
  const range = position < 0 ? current.after : current.before;
  const distance = position < 0 ? -position - 1 : position;
  return range.low <= distance && distance <= range.high;
}

export interface Entry {
  readonly element: unknown;
  readonly isUnknownSpread: boolean;
}

interface Search {
  readonly spans: readonly Span[];
  readonly position: number | undefined;
  readonly limit: number;
  readonly visited: Map<ArrayShape, Set<string>>;
  readonly found: Map<unknown, boolean>;
}

function joined(search: Search, range: Range, low: number, high: number): Range {
  return {
    low: Math.min(range.low + low, search.limit),
    high: Math.min(range.high + high, search.limit),
  };
}

function laterLengths(parts: readonly ArrayPart[]): readonly Range[] {
  const lengths: Range[] = [];
  let later: Range = { low: 0, high: 0 };
  for (const part of parts.toReversed()) {
    lengths.push(later);
    later = { low: later.low + part.low, high: later.high + part.high };
  }
  return lengths.toReversed();
}

function isFirstPlace(search: Search, shape: ArrayShape, { before, after }: Place): boolean {
  const spot = `${before.low}:${before.high}:${after.low}:${after.high}`;
  const known = search.visited.get(shape) ?? new Set<string>();
  if (known.has(spot)) return false;
  search.visited.set(shape, known.add(spot));
  return true;
}

function searchPart(search: Search, part: ArrayPart, around: Place): void {
  if (part.high === 0) return;
  const covered = {
    before: joined(search, around.before, 0, part.high - 1),
    after: joined(search, around.after, 0, part.high - 1),
  };
  if (!isSelected(covered, search.spans, search.position)) return;
  if (part.shape === undefined) {
    const wasUnknown = search.found.get(part.element) === true;
    search.found.set(part.element, wasUnknown || part.isUnknownSpread);
  } else if (isFirstPlace(search, part.shape, around)) {
    searchShape(search, part.shape, around);
  }
}

function searchShape(search: Search, shape: ArrayShape, outer: Place): void {
  const later = laterLengths(shape.parts);
  let { before } = outer;
  for (const [index, part] of shape.parts.entries()) {
    const rest = later[index] ?? { low: 0, high: 0 };
    searchPart(search, part, { before, after: joined(search, outer.after, rest.low, rest.high) });
    before = joined(search, before, part.low, part.high);
  }
}

export function entriesOf(
  shape: ArrayShape,
  spans: readonly Span[],
  position: number | undefined,
): readonly Entry[] {
  let limit = Math.abs(position ?? 0) + 2;
  for (const { from, to } of spans) {
    limit += Math.abs(from) + (Number.isFinite(to) ? Math.abs(to) : 0);
  }
  const search: Search = { spans, position, limit, visited: new Map(), found: new Map() };
  const none = { low: 0, high: 0 };
  searchShape(search, shape, { before: none, after: none });
  return [...search.found].map(([element, isUnknownSpread]) => ({ element, isUnknownSpread }));
}

function slicedLength(length: number, { from, to }: Span): number {
  const boundIn = (bound: number): number =>
    bound < 0 ? Math.max(length + bound, 0) : Math.min(bound, length);
  return Math.max(0, boundIn(to) - boundIn(from));
}

export function sureLengthOf(shape: ArrayShape, spans: readonly Span[]): number {
  const isExact = shape.low === shape.high;
  let { low } = shape;
  for (const span of spans) {
    const canShrink = span.from < 0 && span.to >= 0 && Number.isFinite(span.to);
    low = !isExact && canShrink ? 0 : slicedLength(low, span);
  }
  return low;
}
