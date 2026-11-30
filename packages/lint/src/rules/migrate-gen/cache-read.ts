import { childNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { declaredBy } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { queryOf } from '../migrate-combinators/suggest.ts';
import type { TextOf } from '../migrate-combinators/suggest.ts';
import { cacheGetMemoOf } from '../migrate-cache/memo-names.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Root name of every `typeof <path>` in a type text. */
const TYPEOF_ROOT = /typeof ([A-Za-z_$][\w$]*)/g;

function enclosingGenerator(node: NodeRecord): NodeRecord | undefined {
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (up['generator'] === true) return up;
  }
  return undefined;
}

/** True when `node` or anything inside it declares `name` (a parameter, a local, a catch binding). */
function declaresWithin(node: NodeRecord, name: string): boolean {
  return (
    declaredBy(node).has(name) || childNodes(node).some((child) => declaresWithin(child, name))
  );
}

/**
 * True when the op spec of the generator around `call` may name every root of `query`: the spec stands where the
 * generator does, so a name the generator declares (a parameter, a local) is out of scope there.
 */
function readableAtSpec(call: NodeRecord, query: string): boolean {
  const generator = enclosingGenerator(call);
  const roots = [...query.matchAll(TYPEOF_ROOT)].map(([, root]) => root ?? '');
  return generator === undefined || roots.every((root) => !declaresWithin(generator, root));
}

/**
 * The memo a `Cache.get(<name>, key)` read in a generator reads (T-1394): a module cache built as `const name =
 * Effect.runSync(Cache.make(...))` (or a runtime run of it) that migrate-cache turns into the memoised function `name`.
 * Undefined when the generator declares `name` itself (the op spec cannot name it) or the call is another read.
 */
export function generatorMemoRead(call: NodeRecord, bindings: Bindings): string | undefined {
  const name = cacheGetMemoOf(call, bindings);
  return name !== undefined && readableAtSpec(call, `typeof ${name}`) ? name : undefined;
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

/** The name of the one plain parameter of a non-async arrow callback; undefined for any other callback. */
function onlyParameter(callback: NodeRecord): string | undefined {
  const params = callback['params'] as readonly NodeRecord[];
  const [param] = params;
  const plain = callback['type'] === 'ArrowFunctionExpression' && callback['async'] !== true;
  return plain && params.length === 1 && param?.['type'] === 'Identifier'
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

/**
 * Query of the op `Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))` stands for (T-1399): building the
 * cache cannot fail, so it fails with what its lookup fails with, and needs what its lookup needs. Undefined for any
 * other shape, for a lookup whose op type cannot be named (a block body, a combinator) and for one that names a local
 * of the generator.
 */
export function cacheFlatMapQuery(
  call: NodeRecord,
  bindings: Bindings,
  coreOf: CoreCallee,
  text: TextOf,
): string | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const [construction, callback] = args;
  if (!isMember(effectMemberOf(call['callee'], bindings), 'Effect', 'flatMap')) return undefined;
  if (args.length !== 2 || construction?.['type'] !== 'CallExpression') return undefined;
  if (callback === undefined || !readsGivenCache(callback, bindings)) return undefined;
  const lookup = lookupOf(construction, bindings);
  const query = lookup === undefined ? undefined : lookupQuery(lookup, coreOf, text);
  return query !== undefined && readableAtSpec(call, query) ? query : undefined;
}
