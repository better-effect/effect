import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { queryOf } from '../migrate-combinators/suggest.ts';
import type { TextOf } from '../migrate-combinators/suggest.ts';
import { cacheGetMemoOf } from '../migrate-cache/memo-names.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** The generator function `node` stands in, or undefined. */
function enclosingGenerator(node: NodeRecord): NodeRecord | undefined {
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (up['generator'] === true) return up;
  }
  return undefined;
}

/**
 * True when the op spec written at `site` may name every root of `query`: the spec stands where the generator (or the
 * wrapper) does, so a name `site` declares (a parameter, a local) is out of scope there (T-1395). No site: nothing to check.
 */
function readableAtSpec(site: NodeRecord | undefined, query: string): boolean {
  return site === undefined || inScopeAt(query, site) !== undefined;
}

/**
 * The memo a `Cache.get(<name>, key)` read in a generator reads (T-1394): a module cache built as `const name =
 * Effect.runSync(Cache.make(...))` (or a runtime run of it) that migrate-cache turns into the memoised function `name`.
 * Undefined when the generator declares `name` itself (the op spec cannot name it) or the call is another read.
 */
export function generatorMemoRead(call: NodeRecord, bindings: Bindings): string | undefined {
  const name = cacheGetMemoOf(call, bindings);
  return name !== undefined && readableAtSpec(enclosingGenerator(call), `typeof ${name}`)
    ? name
    : undefined;
}

/** The `lookup` of the options of `Cache.make(options)`, or the first argument of `Cache.makeWith(lookup, options)`. */
function lookupOf(construction: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  const used = effectMemberOf(construction['callee'], bindings);
  const first = (construction['arguments'] as readonly NodeRecord[])[0];
  if (isMember(used, 'Cache', 'makeWith')) return first;
  if (!isMember(used, 'Cache', 'make') || first?.['type'] !== 'ObjectExpression') return undefined;
  const entry = (first['properties'] as readonly NodeRecord[]).find((property) => {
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

/** The query of what `lookup` returns: the call of an arrow's expression body, or a path lookup called; undefined otherwise. */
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

/** The name of the one plain parameter of a non-async arrow callback; undefined for any other callback (a path, a call). */
function onlyParameter(callback: NodeRecord): string | undefined {
  if (callback['type'] !== 'ArrowFunctionExpression' || callback['async'] === true)
    return undefined;
  const params = callback['params'] as readonly NodeRecord[];
  const [param] = params;
  return params.length === 1 && param?.['type'] === 'Identifier'
    ? String(param['name'])
    : undefined;
}

/** True when `callback` is `(cache) => Cache.get(cache, key)`: it reads the cache it is given and nothing else. */
function readsGivenCache(callback: NodeRecord, bindings: Bindings): boolean {
  const given = onlyParameter(callback);
  const body = callback['body'];
  if (given === undefined || !isRecord(body) || body['type'] !== 'CallExpression') return false;
  const args = body['arguments'] as readonly NodeRecord[];
  const isGet = isMember(effectMemberOf(body['callee'], bindings), 'Cache', 'get');
  return isGet && args.length === 2 && args[0]?.['name'] === given;
}

/** The construction of `Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))`, or undefined for any other call. */
function flatMapConstruction(call: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const [construction, callback] = args;
  if (!isMember(effectMemberOf(call['callee'], bindings), 'Effect', 'flatMap')) return undefined;
  if (args.length !== 2 || construction?.['type'] !== 'CallExpression') return undefined;
  return callback !== undefined && readsGivenCache(callback, bindings) ? construction : undefined;
}

/**
 * Query of the op `Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))` stands for (T-1399): building the
 * cache cannot fail, so it fails with what its lookup fails with, and needs what its lookup needs. Undefined for any
 * other shape, for a lookup whose op type cannot be named (a block body, a combinator) and for one that names a local
 * of `site`: the node whose declarations are out of scope where the spec is written (migrate-services writes the spec
 * of its wrapper around the read, T-1414).
 */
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

/** `cacheFlatMapQueryAt` for the read of a generator: the spec stands where the generator does. */
export function cacheFlatMapQuery(
  call: NodeRecord,
  bindings: Bindings,
  coreOf: CoreCallee,
  text: TextOf,
): string | undefined {
  return cacheFlatMapQueryAt(call, bindings, coreOf, text, enclosingGenerator(call));
}
