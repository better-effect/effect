import { isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { queryOf } from '../migrate-combinators/suggest.ts';
import type { TextOf } from '../migrate-combinators/suggest.ts';
import { cacheGetMemoOf } from '../migrate-cache/memo-names.ts';
import type { MemoNames } from '../migrate-cache/memo-names.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function enclosingGenerator(node: NodeRecord): NodeRecord | undefined {
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (up['generator'] === true) return up;
  }
  return undefined;
}

function readableAtSpec(site: NodeRecord | undefined, query: string): boolean {
  return site === undefined || inScopeAt(query, site) !== undefined;
}

export function generatorMemoRead(
  call: NodeRecord,
  bindings: Bindings,
  memoNames: MemoNames,
): string | undefined {
  const name = cacheGetMemoOf(call, bindings, memoNames);
  return name !== undefined && readableAtSpec(enclosingGenerator(call), `typeof ${name}`)
    ? name
    : undefined;
}

function lookupOf(construction: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  const used = effectMemberOf(construction['callee'], bindings);
  const first = nodesOf(construction['arguments'])[0];
  if (isMember(used, 'Cache', 'makeWith')) return first;
  if (!isMember(used, 'Cache', 'make') || first?.['type'] !== 'ObjectExpression') return undefined;
  const entry = nodesOf(first['properties']).find((property) => {
    const key = property['key'];
    return (
      property['type'] === 'Property' &&
      property['computed'] !== true &&
      isRecord(key) &&
      key['name'] === 'lookup'
    );
  });
  const value = entry?.['value'];
  return isRecord(value) ? value : undefined;
}

function lookupQuery(lookup: NodeRecord, coreOf: CoreCallee, text: TextOf): string | undefined {
  if (lookup['type'] === 'ArrowFunctionExpression') {
    const body = lookup['body'];
    return lookup['async'] === true || !isRecord(body) || body['type'] === 'BlockStatement'
      ? undefined
      : queryOf(body, coreOf, text);
  }
  const path = queryOf(lookup, coreOf, text);
  return path === undefined ? undefined : `ReturnType<${path}>`;
}

function onlyParameter(callback: NodeRecord): string | undefined {
  if (callback['type'] !== 'ArrowFunctionExpression' || callback['async'] === true)
    return undefined;
  const params = nodesOf(callback['params']);
  const [param] = params;
  return params.length === 1 && param?.['type'] === 'Identifier'
    ? String(param['name'])
    : undefined;
}

function readsGivenCache(callback: NodeRecord, bindings: Bindings): boolean {
  const given = onlyParameter(callback);
  const body = callback['body'];
  if (given === undefined || !isRecord(body) || body['type'] !== 'CallExpression') return false;
  const args = nodesOf(body['arguments']);
  const isGet = isMember(effectMemberOf(body['callee'], bindings), 'Cache', 'get');
  return isGet && args.length === 2 && args[0]?.['name'] === given;
}

function flatMapConstruction(call: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  const args = nodesOf(call['arguments']);
  const [construction, callback] = args;
  if (!isMember(effectMemberOf(call['callee'], bindings), 'Effect', 'flatMap')) return undefined;
  if (args.length !== 2 || construction?.['type'] !== 'CallExpression') return undefined;
  return callback !== undefined && readsGivenCache(callback, bindings) ? construction : undefined;
}

export function cacheFlatMapQueryAt(
  call: NodeRecord,
  bindings: Bindings,
  coreOf: CoreCallee,
  text: TextOf,
  site: NodeRecord | undefined,
): string | undefined {
  const construction = flatMapConstruction(call, bindings);
  const lookup = construction === undefined ? undefined : lookupOf(construction, bindings);
  const query = lookup === undefined ? undefined : lookupQuery(lookup, coreOf, text);
  return query !== undefined && readableAtSpec(site, query) ? query : undefined;
}

export function cacheFlatMapQuery(
  call: NodeRecord,
  bindings: Bindings,
  coreOf: CoreCallee,
  text: TextOf,
): string | undefined {
  return cacheFlatMapQueryAt(call, bindings, coreOf, text, enclosingGenerator(call));
}
