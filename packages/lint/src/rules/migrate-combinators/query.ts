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
import type { Args, CallSpecParts, TextOf } from './query-parts.ts';
import {
  isBareOpCall,
  isMapMember,
  literalKeyText,
  migratedOpQuery,
  opText,
  providedKeys,
  quoted,
} from './query-parts.ts';

function memberQueries(
  literal: NodeRecord,
  coreOf: CoreCallee,
  allowObject: boolean,
  text?: TextOf,
): readonly string[] | undefined {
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
  const queries: string[] = [];
  for (const member of members) {
    if (!isRecord(member) || member['type'] === 'SpreadElement') return undefined;
    const query = readQuery(member, coreOf, text);
    if (query === undefined) return undefined;
    queries.push(query);
  }
  return queries;
}

function arrowQuery(mapper: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const body = mapper['type'] === 'ArrowFunctionExpression' ? mapper['body'] : undefined;
  return isRecord(body) && body['type'] !== 'BlockStatement'
    ? readQuery(body, coreOf, text)
    : undefined;
}

function pathCallQuery(mapper: NodeRecord, coreOf: CoreCallee): string | undefined {
  const path = entityPath(mapper);
  const core = coreOf(mapper);
  return path === undefined || (core !== undefined && COMBINATORS.has(core))
    ? undefined
    : `ReturnType<typeof ${path}>`;
}

function memberQuery(
  mapper: NodeRecord | undefined,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  return mapper === undefined
    ? undefined
    : (arrowQuery(mapper, coreOf, text) ?? pathCallQuery(mapper, coreOf));
}

function mappedQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (node['type'] !== 'CallExpression' || !isMapMember(node['callee'])) return undefined;
  const args = nodesOf(node['arguments']);
  return args.length === 1 ? memberQuery(args[0], coreOf, text) : undefined;
}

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

function settleQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = innerQuery(args, coreOf, text);
  return inner === undefined ? undefined : opText('never', `Deps<${inner}>`);
}

function timeoutQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  return inner === undefined
    ? undefined
    : opText(`ErrorOf<${inner}> | TimeoutLimitError`, `Deps<${inner}>`);
}

function provideQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
  const inner = args.length === 2 ? innerQuery(args, coreOf, text) : undefined;
  const keys = args[1] === undefined ? undefined : providedKeys(args[1]);
  return inner === undefined || keys === undefined
    ? undefined
    : opText(`ErrorOf<${inner}>`, `Omit<Deps<${inner}>, ${keys}>`);
}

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

type HandlerQueries = readonly (readonly [string, string])[];

function inlineHandlerQuery(
  handler: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
): string | undefined {
  const query = handler['async'] === true ? undefined : arrowQuery(handler, coreOf, text);
  if (query === undefined) return undefined;
  return typeofRoots(query).every((root) => isModuleName(handler, root)) ? query : undefined;
}

function handlerQuery(handler: unknown, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (!isRecord(handler)) return undefined;
  return handler['type'] === 'ArrowFunctionExpression'
    ? inlineHandlerQuery(handler, coreOf, text)
    : pathCallQuery(handler, coreOf);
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

function elseParts(
  inner: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): CallSpecParts | undefined {
  const [, handler] = args;
  if (args.length !== 2 || handler === undefined) return undefined;
  if (handler['type'] === 'ArrowFunctionExpression' && isBareOpCall(handler['body'])) {
    return { error: 'never', deps: `Deps<${inner}>` };
  }
  const query = handlerQuery(handler, coreOf, text);
  return query === undefined
    ? undefined
    : { error: `ErrorOf<${query}>`, deps: `Deps<${inner}> & Deps<${query}>` };
}

export function recoveredParts(
  core: string,
  args: Args,
  coreOf: CoreCallee,
  text?: TextOf,
): CallSpecParts | undefined {
  const inner = innerQuery(args, coreOf, text);
  if (inner === undefined) return undefined;
  if (core === 'orElse') return elseParts(inner, args, coreOf, text);
  const handlers =
    core === 'recover' ? recoverKeys(args) : recoverHandlers(core, args, coreOf, text);
  if (handlers === undefined) return undefined;
  const tags = handlers.map(([tag]) => tag).join(' | ');
  const returned = core === 'recover' ? [] : handlers;
  return {
    error: [
      `Exclude<ErrorOf<${inner}>, { readonly name: ${tags} }>`,
      ...returned.map(([, query]) => `ErrorOf<${query}>`),
    ].join(' | '),
    deps: [`Deps<${inner}>`, ...returned.map(([, query]) => `Deps<${query}>`)].join(' & '),
  };
}

export function readQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
  if (node['type'] === 'CallExpression') {
    const migrated = text === undefined ? undefined : migratedOpQuery(node, text);
    if (migrated !== undefined) return migrated;
    const core = coreOf(node['callee']);
    if (core !== undefined && COMBINATORS.has(core)) {
      return readableCombinatorQuery(core, nodesOf(node['arguments']), coreOf, text);
    }
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}
