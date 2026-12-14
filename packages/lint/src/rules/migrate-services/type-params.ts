import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf } from './edits.ts';
import type { Edit } from './edits.ts';
import { asFunction } from './returns.ts';
import { listOf } from '../../kit/node-guards.ts';

export type Disappears = (ref: NodeRecord) => boolean;

function signatureOwner(ref: NodeRecord): NodeRecord | undefined {
  for (let current = parentOf(ref); current !== undefined; current = parentOf(current)) {
    const fn = asFunction(current);
    if (fn === undefined) continue;
    const body = fn['body'];
    return isRecord(body) && rangeOf(ref)[0] >= rangeOf(body)[0] ? undefined : fn;
  }
  return undefined;
}

function typeParamsOf(
  fn: NodeRecord,
): { readonly holder: NodeRecord; readonly params: readonly NodeRecord[] } | undefined {
  const holder = fn['typeParameters'];
  if (!isRecord(holder) || !Array.isArray(holder['params'])) return undefined;
  const params = listOf(holder['params']).filter(isRecord);
  return params.length === 0 ? undefined : { holder, params };
}

function isInside(node: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(node);
  const [outerStart, outerEnd] = rangeOf(outer);
  return start >= outerStart && end <= outerEnd;
}

function onlyReadIn(fn: NodeRecord, name: string, removed: readonly NodeRecord[]): boolean {
  return descendantsOf(fn)
    .filter(
      (node) => node['type'] === 'TSTypeReference' && identifierName(node['typeName']) === name,
    )
    .every((read) => removed.some((ref) => isInside(read, ref)));
}

function removedRefs(fn: NodeRecord, disappears: Disappears): readonly NodeRecord[] {
  const body = fn['body'];
  const bodyStart = isRecord(body) ? rangeOf(body)[0] : Number.POSITIVE_INFINITY;
  return descendantsOf(fn).filter(
    (node) =>
      node['type'] === 'TSTypeReference' && rangeOf(node)[0] < bodyStart && disappears(node),
  );
}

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
