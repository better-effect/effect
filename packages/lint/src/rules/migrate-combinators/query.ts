import type { NodeRecord } from '../../kit/ast.ts';
import { entityPath, isRecord, nodesOf } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { listOf } from '../../kit/node-guards.ts';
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
import type { Args, CallSpecParts, Query, TextOf } from './query-parts.ts';
import {
  isMapMember,
  literalKeyText,
  migratedOpQuery,
  opQuery,
  opText,
  providedKeys,
  quoted,
  typeQuery,
} from './query-parts.ts';

function memberQueries(
  literal: NodeRecord,
  coreOf: CoreCallee,
  allowObject: boolean,
  text?: TextOf,
): readonly Query[] | undefined {
  let members: readonly unknown[];
  if (literal['type'] === 'ArrayExpression') {
    members = listOf(literal['elements']);
  } else if (allowObject && literal['type'] === 'ObjectExpression') {
    const properties = nodesOf(literal['properties']);
    if (properties.some((property) => property['type'] !== 'Property')) return undefined;
    members = properties.map((property) => property['value']);
  } else {
    return undefined;
  }
  if (members.length === 0) return undefined;
  const queries: Query[] = [];
  for (const member of members) {
    if (!isRecord(member) || member['type'] === 'SpreadElement') return undefined;
    const query = readQuery(member, coreOf, text);
    if (query === undefined) return undefined;
    queries.push(query);
  }
  return queries;
}

function arrowQuery(mapper: NodeRecord, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const body = mapper['type'] === 'ArrowFunctionExpression' ? mapper['body'] : undefined;
  return isRecord(body) && body['type'] !== 'BlockStatement'
    ? readQuery(body, coreOf, text)
    : undefined;
}

function pathCallQuery(mapper: NodeRecord, coreOf: CoreCallee): Query | undefined {
  const path = entityPath(mapper);
  const core = coreOf(mapper);
  return path === undefined || (core !== undefined && COMBINATORS.has(core))
    ? undefined
    : typeQuery(`ReturnType<typeof ${path}>`);
}

function memberQuery(
  mapper: NodeRecord | undefined,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
  return mapper === undefined
    ? undefined
    : (arrowQuery(mapper, coreOf, text) ?? pathCallQuery(mapper, coreOf));
}

function mappedQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  if (node['type'] !== 'CallExpression' || !isMapMember(node['callee'])) return undefined;
  const args = nodesOf(node['arguments']);
  return args.length === 1 ? memberQuery(args[0], coreOf, text) : undefined;
}

function wrappedQuery(query: Query): Query {
  return opQuery(opText(`ErrorOf<${query.text}>`, `Deps<${query.text}>`), {
    error: query.error,
    deps: query.deps,
  });
}

function forEachQuery(args: Args, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const query = memberQuery(args[1], coreOf, text);
  return query === undefined ? undefined : wrappedQuery(query);
}

export function innerQuery(args: Args, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const [operand] = args;
  return operand === undefined || operand['type'] === 'SpreadElement'
    ? undefined
    : readQuery(operand, coreOf, text);
}

function settleQuery(args: Args, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const inner = innerQuery(args, coreOf, text);
  return inner === undefined
    ? undefined
    : opQuery(opText('never', `Deps<${inner.text}>`), { error: 'never', deps: inner.deps });
}

function timeoutQuery(args: Args, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  return inner === undefined
    ? undefined
    : opQuery(opText(`ErrorOf<${inner.text}> | TimeoutLimitError`, `Deps<${inner.text}>`), {
        error: `${inner.error} | TimeoutLimitError`,
        deps: inner.deps,
      });
}

function provideQuery(args: Args, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  const keys = args[1] === undefined ? undefined : providedKeys(args[1]);
  return inner === undefined || keys === undefined
    ? undefined
    : opQuery(opText(`ErrorOf<${inner.text}>`, `Omit<Deps<${inner.text}>, ${keys}>`), {
        error: inner.error,
        deps: `Omit<${inner.deps}, ${keys}>`,
      });
}

function joined(parts: readonly string[], separator: string): string {
  return parts.join(separator);
}

function collectionQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
  const [literal] = args;
  if (literal === undefined || (name !== 'all' && args.length !== 1)) return undefined;
  const mapped = mappedQuery(literal, coreOf, text);
  if (mapped !== undefined) return wrappedQuery(mapped);
  const queries = memberQueries(literal, coreOf, name === 'all', text);
  return queries === undefined
    ? undefined
    : opQuery(
        opText(
          joined(
            queries.map((query) => `ErrorOf<${query.text}>`),
            ' | ',
          ),
          joined(
            queries.map((query) => `Deps<${query.text}>`),
            ' & ',
          ),
        ),
        {
          error: joined(
            queries.map((query) => query.error),
            ' | ',
          ),
          deps: joined(
            queries.map((query) => query.deps),
            ' & ',
          ),
        },
      );
}

function preservingQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
  return EFFECT_PRESERVING.has(name) && args.length !== 2
    ? undefined
    : innerQuery(args, coreOf, text);
}

function combinatorQuery(
  name: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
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

function readableCombinatorQuery(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
  if (RECOVERING.has(core)) return recoveryQuery(core, args, coreOf, text);
  return SPEC_UNKNOWN.has(core) ? undefined : combinatorQuery(core, args, coreOf, text);
}

type HandlerQueries = readonly (readonly [string, string])[];

function inlineHandlerQuery(
  handler: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  const query = handler['async'] === true ? undefined : arrowQuery(handler, coreOf, text);
  if (query === undefined) return undefined;
  return typeofRoots(query.text).every((root) => isModuleName(handler, root))
    ? query.text
    : undefined;
}

function handlerQuery(handler: unknown, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (!isRecord(handler)) return undefined;
  if (handler['type'] === 'ArrowFunctionExpression')
    return inlineHandlerQuery(handler, coreOf, text);
  const query = pathCallQuery(handler, coreOf);
  return query === undefined ? undefined : query.text;
}

function objectHandlers(
  handlers: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
): HandlerQueries | undefined {
  if (handlers['type'] !== 'ObjectExpression') return undefined;
  const entries: (readonly [string, string])[] = [];
  for (const property of nodesOf(handlers['properties'])) {
    const tag = literalKeyText(property);
    const query = tag === undefined ? undefined : handlerQuery(property['value'], coreOf, text);
    if (tag === undefined || query === undefined) return undefined;
    entries.push([tag, query]);
  }
  return entries.length === 0 ? undefined : entries;
}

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

function recoverKeys(args: Args): HandlerQueries | undefined {
  const [, second] = args;
  if (args.length !== 2 || second?.['type'] !== 'ObjectExpression') return undefined;
  const keys: (readonly [string, string])[] = [];
  for (const property of nodesOf(second['properties'])) {
    const tag = property['method'] === true ? undefined : literalKeyText(property);
    if (tag === undefined) return undefined;
    keys.push([tag, '']);
  }
  return keys.length === 0 ? undefined : keys;
}

function withHandlers(head: string, handlers: readonly string[], separator: string): string {
  return [head, ...handlers].join(separator);
}

function recoveryQuery(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): Query | undefined {
  const inner = innerQuery(args, coreOf, text);
  if (inner === undefined) return undefined;
  const handlers =
    core === 'recover' ? recoverKeys(args) : recoverHandlers(core, args, coreOf, text);
  if (handlers === undefined) return undefined;
  const returned = core === 'recover' ? [] : handlers;
  const tags = handlers.map(([tag]) => tag).join(' | ');
  const handlerErrors = returned.map(([, query]) => `ErrorOf<${query}>`);
  const handlerDeps = returned.map(([, query]) => `Deps<${query}>`);
  return opQuery(
    opText(
      withHandlers(
        `Exclude<ErrorOf<${inner.text}>, { readonly name: ${tags} }>`,
        handlerErrors,
        ' | ',
      ),
      withHandlers(`Deps<${inner.text}>`, handlerDeps, ' & '),
    ),
    {
      error: withHandlers(
        `Exclude<${inner.error}, { readonly name: ${tags} }>`,
        handlerErrors,
        ' | ',
      ),
      deps: withHandlers(inner.deps, handlerDeps, ' & '),
    },
  );
}

export function recoveredParts(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): CallSpecParts | undefined {
  const query = recoveryQuery(core, args, coreOf, text);
  return query === undefined ? undefined : { error: query.error, deps: query.deps };
}

export function readQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): Query | undefined {
  if (node['type'] === 'CallExpression') {
    const migrated = text === undefined ? undefined : migratedOpQuery(node, text);
    if (migrated !== undefined) return migrated;
    const core = coreOf(node['callee']);
    if (core !== undefined && COMBINATORS.has(core)) {
      return readableCombinatorQuery(core, nodesOf(node['arguments']), coreOf, text);
    }
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : typeQuery(`ReturnType<typeof ${path}>`);
  }
  const path = entityPath(node);
  return path === undefined ? undefined : typeQuery(`typeof ${path}`);
}
