import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf } from './edits.ts';
import type { Edit } from './edits.ts';
import { asFunction } from './returns.ts';

/** True for a type reference that this rule removes from a signature (a layer parameter type, a dropped return type). */
export type Disappears = (ref: NodeRecord) => boolean;

/** The function whose parameters or return type hold `ref` (not its body), if any. */
function signatureOwner(ref: NodeRecord): NodeRecord | undefined {
  for (let current = parentOf(ref); current !== undefined; current = parentOf(current)) {
    const fn = asFunction(current);
    if (fn === undefined) continue;
    const body = fn['body'];
    return isRecord(body) && rangeOf(ref)[0] >= rangeOf(body)[0] ? undefined : fn;
  }
  return undefined;
}

/** The type parameter list of a function and its entries, or undefined when it declares none. */
function typeParamsOf(
  fn: NodeRecord,
): { readonly holder: NodeRecord; readonly params: readonly NodeRecord[] } | undefined {
  const holder = fn['typeParameters'];
  if (!isRecord(holder) || !Array.isArray(holder['params'])) return undefined;
  const params = (holder['params'] as readonly unknown[]).filter(isRecord);
  return params.length === 0 ? undefined : { holder, params };
}

function isInside(node: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(node);
  const [outerStart, outerEnd] = rangeOf(outer);
  return start >= outerStart && end <= outerEnd;
}

/** True when every read of the type parameter `name` in `fn` sits inside one of the `removed` references. */
function onlyReadIn(fn: NodeRecord, name: string, removed: readonly NodeRecord[]): boolean {
  return descendantsOf(fn)
    .filter(
      (node) => node['type'] === 'TSTypeReference' && identifierName(node['typeName']) === name,
    )
    .every((read) => removed.some((ref) => isInside(read, ref)));
}

/** The type references in the parameters and return type of `fn` that this rule removes, in source order. */
function removedRefs(fn: NodeRecord, disappears: Disappears): readonly NodeRecord[] {
  const body = fn['body'];
  const bodyStart = isRecord(body) ? rangeOf(body)[0] : Number.POSITIVE_INFINITY;
  return descendantsOf(fn).filter(
    (node) =>
      node['type'] === 'TSTypeReference' && rangeOf(node)[0] < bodyStart && disappears(node),
  );
}

/**
 * Edit that drops the type parameters of the function around `ref` that nothing reads once this rule has removed the
 * layer types of its signature (`routerLayer<E>(adapters: Layer.Layer<A, E>)` loses `<E>`, T-1391). Only the first
 * removed reference of a signature carries the edit, so two fixes of one pass never both write it.
 */
export function unusedTypeParamsEdit(
  sourceCode: SourceCode,
  ref: NodeRecord,
  disappears: Disappears,
): Edit | undefined {
  const fn = signatureOwner(ref);
  const list = fn === undefined ? undefined : typeParamsOf(fn);
  if (fn === undefined || list === undefined) return undefined;
  const removed = removedRefs(fn, disappears);
  if (removed[0] !== ref) return undefined;
  const kept = list.params.filter(
    (param) => !onlyReadIn(fn, identifierName(param['name']) ?? '', removed),
  );
  if (kept.length === list.params.length) return undefined;
  const texts = kept.map((param) => sourceCode.getText(asNode(param)));
  return { range: rangeOf(list.holder), text: kept.length === 0 ? '' : `<${texts.join(', ')}>` };
}
