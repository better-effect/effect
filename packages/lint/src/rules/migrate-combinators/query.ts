import type { NodeRecord } from '../../kit/ast.ts';
import { entityPath, isRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { isModuleName, typeofRoots } from '../../kit/spec-scope.ts';
import {
  COMBINATORS,
  EFFECT_CATCH_TAG,
  EFFECT_FOR_EACH,
  EFFECT_PRESERVING,
  RECOVERING,
  SPEC_PRESERVING,
  SPEC_UNKNOWN,
} from './combinator-keys.ts';
import type { Args, CallSpecParts, TextOf } from './query-parts.ts';
import {
  isMapMember,
  literalKeyText,
  migratedOpQuery,
  opText,
  providedKeys,
  quoted,
} from './query-parts.ts';

/** Queries of every member of an `all`/`race`/`any` literal, or undefined when one is not an op or the literal is open. */
function memberQueries(
  literal: NodeRecord,
  coreOf: CoreCallee,
  allowObject: boolean,
  text?: TextOf,
): readonly string[] | undefined {
  let members: readonly unknown[];
  if (literal['type'] === 'ArrayExpression') {
    members = literal['elements'] as readonly unknown[];
  } else if (allowObject && literal['type'] === 'ObjectExpression') {
    const properties = literal['properties'] as readonly NodeRecord[];
    if (properties.some((property) => property['type'] !== 'Property')) return undefined;
    members = properties.map((property) => property['value']);
  } else {
    return undefined;
  }
  if (members.length === 0) return undefined;
  const queries: string[] = [];
  for (const member of members) {
    if (!isRecord(member) || member['type'] === 'SpreadElement') return undefined;
    const query = readQuery(member, coreOf, text);
    if (query === undefined) return undefined;
    queries.push(query);
  }
  return queries;
}

/** Query of the expression body of an arrow callback; undefined for a block body or any other callback. */
function arrowQuery(mapper: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const body = mapper['type'] === 'ArrowFunctionExpression' ? mapper['body'] : undefined;
  return isRecord(body) && body['type'] !== 'BlockStatement'
    ? readQuery(body, coreOf, text)
    : undefined;
}

/** `ReturnType<typeof f>` of a callback given as a path `f` that is not a combinator; undefined otherwise. */
function pathCallQuery(mapper: NodeRecord, coreOf: CoreCallee): string | undefined {
  const path = entityPath(mapper);
  const core = coreOf(mapper);
  return path === undefined || (core !== undefined && COMBINATORS.has(core))
    ? undefined
    : `ReturnType<typeof ${path}>`;
}

/**
 * Query of every member a callback maps to: the arrow's expression body (`(x) => op(x)`) or the calls of a path
 * callback (`f`, `svc.f`). Undefined for any other callback (a block body, a call, a combinator, a missing one).
 */
function memberQuery(
  mapper: NodeRecord | undefined,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  return mapper === undefined
    ? undefined
    : (arrowQuery(mapper, coreOf, text) ?? pathCallQuery(mapper, coreOf));
}

/**
 * Query of the members of `xs.map(f)`: every member has the op type `memberQuery` reads from the callback, so one
 * query states them all, the same as for `Effect.forEach(xs, f)` (T-1382). Undefined for any other shape (a block
 * body, a computed `map`, a second argument, a spread).
 */
function mappedQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (node['type'] !== 'CallExpression' || !isMapMember(node['callee'])) return undefined;
  const args = node['arguments'] as Args;
  return args.length === 1 ? memberQuery(args[0], coreOf, text) : undefined;
}

/**
 * `Effect.forEach(xs, f, options?)`, which becomes `all(xs.map(f), options)`: the op type of every member, read from
 * an arrow's expression body or from the calls of a path callback.
 */
function forEachQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const query = memberQuery(args[1], coreOf, text);
  return query === undefined ? undefined : opText(`ErrorOf<${query}>`, `Deps<${query}>`);
}

export function innerQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const [operand] = args;
  return operand === undefined || operand['type'] === 'SpreadElement'
    ? undefined
    : readQuery(operand, coreOf, text);
}

/** `settle(op)`: never fails, keeps the deps of `op`. */
function settleQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = innerQuery(args, coreOf, text);
  return inner === undefined ? undefined : opText('never', `Deps<${inner}>`);
}

/** `timeout(op, ms)`: the errors of `op` plus `TimeoutLimitError`, its deps. */
function timeoutQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  return inner === undefined
    ? undefined
    : opText(`ErrorOf<${inner}> | TimeoutLimitError`, `Deps<${inner}>`);
}

/** `provide(op, deps)`: the errors of `op`, its deps without the provided keys. */
function provideQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  const keys = args[1] === undefined ? undefined : providedKeys(args[1]);
  return inner === undefined || keys === undefined
    ? undefined
    : opText(`ErrorOf<${inner}>`, `Omit<Deps<${inner}>, ${keys}>`);
}

/** `all`/`race`/`any` over a literal or a mapped list: the union of the member errors, the intersection of their deps. */
function collectionQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  const [literal] = args;
  if (literal === undefined || (name !== 'all' && args.length !== 1)) return undefined;
  const mapped = mappedQuery(literal, coreOf, text);
  if (mapped !== undefined) return opText(`ErrorOf<${mapped}>`, `Deps<${mapped}>`);
  const queries = memberQueries(literal, coreOf, name === 'all', text);
  return queries === undefined
    ? undefined
    : opText(
        queries.map((query) => `ErrorOf<${query}>`).join(' | '),
        queries.map((query) => `Deps<${query}>`).join(' & '),
      );
}

/** `map(op, f)`, `tap`, `shield`: the query of `op`. The Effect forms (T-1417) are read data-first only, with two arguments. */
function preservingQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  return EFFECT_PRESERVING.has(name) && args.length !== 2
    ? undefined
    : innerQuery(args, coreOf, text);
}

/** Query of a call of core combinator `name`: an op type built from the queries of its op arguments. */
function combinatorQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  if (SPEC_PRESERVING.has(name) || EFFECT_PRESERVING.has(name)) {
    return preservingQuery(name, args, coreOf, text);
  }
  switch (name) {
    case 'settle':
      return settleQuery(args, coreOf, text);
    case 'timeout':
      return timeoutQuery(args, coreOf, text);
    case 'provide':
      return provideQuery(args, coreOf, text);
    case 'all':
    case 'race':
    case 'any':
      return collectionQuery(name, args, coreOf, text);
    case EFFECT_FOR_EACH:
      return forEachQuery(args, coreOf, text);
    default:
      return undefined;
  }
}

/** Query of a combinator call: a recover read through its named handlers, none for any other `SPEC_UNKNOWN` call. */
function readableCombinatorQuery(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  if (RECOVERING.has(core)) {
    const parts = recoveredParts(core, args, coreOf, text);
    return parts === undefined ? undefined : opText(parts.error, parts.deps);
  }
  return SPEC_UNKNOWN.has(core) ? undefined : combinatorQuery(core, args, coreOf, text);
}

/** `[tag, query]` of each handler of a recover: the tag text (`'Boom'`) and the query of what the handler returns. */
type HandlerQueries = readonly (readonly [string, string])[];

/**
 * Query of an inline arrow handler (`(e) => onBoom(e)`): the query of its expression body, which is what the handler
 * returns, when every name the query reads with `typeof` is a module name where the arrow stands. A parameter of the
 * arrow or a local of the generator body is out of scope at the op spec, so such a handler, a block body or an async
 * arrow has no query and the recover falls back.
 */
function inlineHandlerQuery(
  handler: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  const query = handler['async'] === true ? undefined : arrowQuery(handler, coreOf, text);
  if (query === undefined) return undefined;
  return typeofRoots(query).every((root) => isModuleName(handler, root)) ? query : undefined;
}

/**
 * Query of a handler: a path (not a combinator or an `effect` member) as `ReturnType<typeof handler>`, an inline arrow
 * by `inlineHandlerQuery` (T-1389); undefined for anything else.
 */
function handlerQuery(handler: unknown, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (!isRecord(handler)) return undefined;
  return handler['type'] === 'ArrowFunctionExpression'
    ? inlineHandlerQuery(handler, coreOf, text)
    : pathCallQuery(handler, coreOf);
}

/** Handler queries of a `{ Tag: handler, ... }` literal; undefined when one entry cannot be named or there is none. */
function objectHandlers(
  handlers: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
): HandlerQueries | undefined {
  if (handlers['type'] !== 'ObjectExpression') return undefined;
  const entries: (readonly [string, string])[] = [];
  for (const property of handlers['properties'] as readonly NodeRecord[]) {
    const tag = literalKeyText(property);
    const query = tag === undefined ? undefined : handlerQuery(property['value'], coreOf, text);
    if (tag === undefined || query === undefined) return undefined;
    entries.push([tag, query]);
  }
  return entries.length === 0 ? undefined : entries;
}

/** Handler queries of `Effect.catchTag(op, 'Tag', handler)`, `recover(op, handlers)` and `Effect.catchTags(op, handlers)`. */
function recoverHandlers(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): HandlerQueries | undefined {
  const [, second, third] = args;
  if (core === EFFECT_CATCH_TAG) {
    const tag =
      args.length === 3 && second?.['type'] === 'Literal' ? quoted(second['value']) : undefined;
    const query = tag === undefined ? undefined : handlerQuery(third, coreOf, text);
    return tag === undefined || query === undefined ? undefined : [[tag, query]];
  }
  return args.length === 2 && second !== undefined
    ? objectHandlers(second, coreOf, text)
    : undefined;
}

/**
 * What core's `Recovered` type gives a recover of an op by named handlers, spelled with names the codemod imports:
 * the operand's errors minus the recovered tags plus `ErrorOf` of each handler's return type, the operand's deps plus
 * `ReturnedDeps` of each (a handler may return a plain value, whose deps are `{}`). Undefined when the operand has no
 * query or a handler cannot be named at the op spec (an inline arrow over a parameter or a local, a function
 * expression, a computed or spread entry, a non-literal tag).
 */
export function recoveredParts(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): CallSpecParts | undefined {
  const inner = innerQuery(args, coreOf, text);
  const handlers = inner === undefined ? undefined : recoverHandlers(core, args, coreOf, text);
  if (inner === undefined || handlers === undefined) return undefined;
  const tags = handlers.map(([tag]) => tag).join(' | ');
  return {
    error: [
      `Exclude<ErrorOf<${inner}>, { readonly name: ${tags} }>`,
      ...handlers.map(([, query]) => `ErrorOf<${query}>`),
    ].join(' | '),
    deps: [`Deps<${inner}>`, ...handlers.map(([, query]) => `ReturnedDeps<${query}>`)].join(' & '),
  };
}

/** Query of `node` before the scope check (see `queryOf`); the combinator readers recurse through it. */
export function readQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (node['type'] === 'CallExpression') {
    const migrated = text === undefined ? undefined : migratedOpQuery(node, text);
    if (migrated !== undefined) return migrated;
    const core = coreOf(node['callee']);
    if (core !== undefined && COMBINATORS.has(core)) {
      return readableCombinatorQuery(core, node['arguments'] as Args, coreOf, text);
    }
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}
