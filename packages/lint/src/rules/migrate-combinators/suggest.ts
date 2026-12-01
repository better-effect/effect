import type { SourceCode } from '@oxlint/plugins';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { withOpName } from '../../kit/op-naming.ts';
import { inScopeAt, isModuleName, typeofRoots } from '../../kit/spec-scope.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function entityPath(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = nameOf(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = entityPath(node['object']);
  const property = nameOf(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

/** Core combinators whose result keeps the errors and deps of their first (op) argument. */
const SPEC_PRESERVING: ReadonlySet<string> = new Set(['map', 'tap', 'shield']);

/**
 * Classifier keys of the Effect members the codemod rewrites into a core combinator (T-1370): a generator can be
 * converted while its `yield*` operand is still in the Effect form, so the operand is read as its core form.
 * `Effect.forEach(xs, f, options)` becomes `all(xs.map(f), options)`; `Effect.catchTags(op, handlers)` and
 * `Effect.catchTag(op, tag, handler)` become `recover(op, { ... })`.
 */
const EFFECT_FOR_EACH = 'Effect.forEach';
const EFFECT_CATCH_TAG = 'Effect.catchTag';
const EFFECT_RECOVERING: ReadonlySet<string> = new Set(['Effect.catchTags', EFFECT_CATCH_TAG]);
/** Classifier key of any other member of an `effect` module: a call of it has no query (never `typeof Effect.x`). */
const EFFECT_OPAQUE = 'effect:*';
/**
 * Effect forms that keep the errors and deps of their first (op) argument (T-1417): `Effect.map(op, f)` and
 * `Effect.as(op, value)` become core `map`, whose callback is plain (a throw is a defect, never an error). Both are
 * read only in their data-first form with two arguments. `Effect.tap` is not here: its callback may return an effect
 * that adds its own errors and deps.
 */
const EFFECT_PRESERVING: ReadonlySet<string> = new Set(['Effect.map', 'Effect.as']);

/** Combinators that keep the deps of their first (op) argument and take their errors from handlers. */
const RECOVERING: ReadonlySet<string> = new Set(['recover', ...EFFECT_RECOVERING]);

/**
 * Generic core combinators whose result spec the syntax cannot state: `ReturnType<typeof f>` of one loses its type
 * arguments, so the caller falls back. `mapError`/`orElse` take the new failure from the return type of a callback;
 * `recover` needs the return types of its handlers, so it is read only when every handler can be named at the op
 * spec: a path (T-1383) or an inline arrow over module names (T-1389).
 */
const SPEC_UNKNOWN: ReadonlySet<string> = new Set([
  'mapError',
  'orElse',
  ...RECOVERING,
  EFFECT_OPAQUE,
]);

/** Callees `queryOf` reads through their operands instead of `ReturnType<typeof callee>`. */
const COMBINATORS: ReadonlySet<string> = new Set([
  ...SPEC_PRESERVING,
  ...EFFECT_PRESERVING,
  ...SPEC_UNKNOWN,
  'settle',
  'timeout',
  'provide',
  'all',
  'race',
  'any',
  EFFECT_FOR_EACH,
]);

/**
 * Classifier key of a resolved `effect` member for `queryOf`/`callSpecOf` (compose it after a `CoreCallee`): the key
 * of an Effect form with a core counterpart, `EFFECT_OPAQUE` for any other member, undefined when nothing resolved.
 */
export function effectFormOf(used: EffectMember | undefined): string | undefined {
  if (used === undefined) return undefined;
  const key = `${used.module}.${used.member}`;
  const readable =
    key === EFFECT_FOR_EACH || EFFECT_RECOVERING.has(key) || EFFECT_PRESERVING.has(key);
  return readable ? key : EFFECT_OPAQUE;
}

type Args = readonly NodeRecord[];

/** What a `use(call)` of a call adds to an op spec: the failure and deps type texts (each may be absent). */
export interface CallSpec {
  readonly error: string;
  readonly deps: string | undefined;
}

/** A `CallSpec` whose failure and deps are both stated. */
type CallSpecParts = CallSpec & { readonly deps: string };

function opText(errors: string, deps: string): string {
  return `Op<unknown, ${errors}, ${deps}>`;
}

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

/** True when `callee` is a non-computed `<object>.map` member. */
function isMapMember(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    nameOf(callee['property']) === 'map'
  );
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

/** `'name'` for a string that needs no escaping; undefined for anything else. */
function quoted(name: unknown): string | undefined {
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

/** `'name'` for a plain or string-literal key that needs no escaping; undefined for any other property. */
function literalKeyText(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return quoted(key['type'] === 'Identifier' ? key['name'] : key['value']);
}

/** Union of the literal keys an object literal provides, `keyof typeof path` for a path; undefined otherwise. */
function providedKeys(node: NodeRecord): string | undefined {
  if (node['type'] !== 'ObjectExpression') {
    const path = entityPath(node);
    return path === undefined ? undefined : `keyof typeof ${path}`;
  }
  const keys: string[] = [];
  for (const property of node['properties'] as readonly NodeRecord[]) {
    const key = literalKeyText(property);
    if (key === undefined) return undefined;
    keys.push(key);
  }
  return keys.length === 0 ? 'never' : keys.join(' | ');
}

function innerQuery(args: Args, coreOf: CoreCallee, text?: TextOf): string | undefined {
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
function recoveredParts(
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

/** Source text of a node. */
export type TextOf = (node: NodeRecord) => string;

/**
 * Type query of an already migrated `op<Spec>('name')(async ...)` call: `ReturnType<ReturnType<typeof op<Spec>>>`
 * carries the spec's errors and deps (its value type is not read), so the call can feed `ErrorOf` and `Deps`.
 * Undefined for any other call, or without a plain `op` callee.
 */
function migratedOpQuery(call: NodeRecord, text: TextOf): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  if (nameOf(callee['callee']) !== 'op') return undefined;
  const typeArgs = callee['typeArguments'] ?? callee['typeParameters'];
  const params = isRecord(typeArgs) ? typeArgs['params'] : undefined;
  const spec = Array.isArray(params) && isRecord(params[0]) ? text(params[0]) : '{}';
  return `ReturnType<ReturnType<typeof op<${spec}>>>`;
}

/** Query of `node` before the scope check (see `queryOf`); the combinator readers recurse through it. */
function readQuery(node: NodeRecord, coreOf: CoreCallee, text?: TextOf): string | undefined {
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

/**
 * `typeof f` for a path, `ReturnType<typeof f>` for a call of a path; undefined for anything else.
 * `ReturnType<typeof map>` of a GENERIC function drops its type arguments (`Op<unknown, unknown, {}>`), so a call of a
 * generic core combinator (one bound to `@better-effect/core`, see `coreCalleeOf`) is read from its op arguments:
 * `map(inner, f)` is the query of `inner`, `settle`/`timeout`/`provide`/`all`/`race`/`any` an op type built from the
 * queries of their ops, `recover` by handlers it can name the op type of core's `Recovered`, and a combinator whose
 * result the syntax cannot state (`mapError`, `orElse`, a recover by a handler over a local, ...) has no query: the
 * caller falls back instead of writing a wrong spec. A call of any other function,
 * including an own function named `map`, keeps `ReturnType<typeof f>`. A `coreOf` composed with `effectFormOf` also
 * reads the Effect forms of those combinators (T-1370) and gives no query for a call of any other `effect` member.
 *
 * Every name the query reads with `typeof` must be in scope at the op spec (T-1395): `site` is the outermost node
 * between `node` and the spec (the generator body, a callback around `node`, `node` itself), and a query that names
 * something declared inside it (a callback parameter, a body local, a shadowing block local) is undefined. Without a
 * `site` nothing is checked: the repair stage reads a view without parameters and checks the scope itself.
 */
export function queryOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
): string | undefined {
  return scopedAt(readQuery(node, coreOf, text), site);
}

/**
 * `type` when there is no `site` or nothing it reads with `typeof` is declared inside `site`, `hoisted` names apart
 * (see `queryOf`, `inScopeAt`).
 */
function scopedAt(
  type: string | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): string | undefined {
  return site === undefined ? type : inScopeAt(type, site, hoisted);
}

/** Recovered entries (see `recoveredParts`) when neither names anything declared inside `site`. */
function scopedParts(
  parts: CallSpecParts | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): CallSpecParts | undefined {
  const both = parts === undefined ? undefined : `${parts.error} & ${parts.deps}`;
  return scopedAt(both, site, hoisted) === undefined ? undefined : parts;
}

/** Class name of a `new X(...)` expression. */
export function newClassOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'NewExpression'
    ? entityPath(node['callee'])
    : undefined;
}

function negativeNumberType(node: NodeRecord): string | undefined {
  const arg = node['argument'];
  return node['operator'] === '-' && isRecord(arg) && typeof arg['value'] === 'number'
    ? 'number'
    : undefined;
}

function primitiveLiteralType(node: NodeRecord): string | undefined {
  const kind = typeof node['value'];
  return kind === 'string' || kind === 'number' || kind === 'boolean' ? kind : undefined;
}

/** Failure type text for an `Effect.fail` argument: class, widened primitive or `typeof id`; undefined otherwise. */
export function failureTypeOf(node: unknown): string | undefined {
  const klass = newClassOf(node);
  if (klass !== undefined) return klass;
  if (!isRecord(node)) return undefined;
  switch (node['type']) {
    case 'Identifier':
      return `typeof ${String(node['name'])}`;
    case 'TemplateLiteral':
      return 'string';
    case 'UnaryExpression':
      return negativeNumberType(node);
    case 'Literal':
      return primitiveLiteralType(node);
    default:
      return undefined;
  }
}

/**
 * Renders `op<{ errors; deps }>('name')(async ({ ... }) => { body })` with the given context members. The
 * caller passes the SP-15 name of the op (`opNameAt`); without one the body stays an anonymous arrow.
 */
export function opBlock(
  sourceCode: SourceCode,
  errors: readonly string[],
  deps: readonly string[],
  context: readonly string[],
  body: readonly string[],
  name?: string,
): string {
  const members: string[] = [];
  const errorList = [...new Set(errors)];
  const depList = [...new Set(deps)];
  if (errorList.length > 0) members.push(`errors: ${errorList.join(' | ')}`);
  if (depList.length > 0) members.push(`deps: ${depList.join(' & ')}`);
  const spec = members.length === 0 ? '' : `<{ ${members.join('; ')} }>`;
  const ctx = context.length === 0 ? '()' : `({ ${context.join(', ')} })`;
  const text = `${emittedName(sourceCode, 'op')}${spec}()(async ${ctx} => {\n${body.map((line) => `  ${line}`).join('\n')}\n})`;
  return name === undefined ? text : withOpName(text, name);
}

/** True when `node` is an identifier named `param` that reads the parameter (not a property name or object key). */
function isRenamedReference(node: NodeRecord, param: string): boolean {
  if (nameOf(node) !== param) return false;
  const parent = parentOf(node);
  const isMember =
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true;
  const isKey =
    parent?.['type'] === 'Property' &&
    parent['key'] === node &&
    parent['computed'] !== true &&
    parent['shorthand'] !== true;
  return !isMember && !isKey;
}

/** Source text of `body` with every reference to parameter `param` renamed to `to`. */
export function renamed(
  sourceCode: SourceCode,
  body: NodeRecord,
  param: string,
  to: string,
): string {
  const [start, end] = rangeOf(body);
  const hits: (readonly [number, number])[] = [];
  const walk = (node: NodeRecord): void => {
    if (isRenamedReference(node, param)) hits.push(rangeOf(node));
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  let out = '';
  let position = start;
  for (const [from, upTo] of hits.sort((a, b) => a[0] - b[0])) {
    out += sourceCode.text.slice(position, from) + to;
    position = upTo;
  }
  return out + sourceCode.text.slice(position, end);
}

/** Text of a node. */
export function textOf(sourceCode: SourceCode, node: NodeRecord): string {
  return sourceCode.getText(asNode(node));
}

/**
 * Spec entries for a called operand. A call of a function, or of a combinator whose result the syntax can state, reads
 * its query (`ErrorOf<q>`, `Deps<q>`). `recover(op, handlers)` (and `Effect.catchTags`/`Effect.catchTag` under a
 * `coreOf` with `effectFormOf`) whose handlers can all be named gets the entries of core's `Recovered` (T-1383; an
 * inline arrow over module names stands for its body's query, T-1389); with a handler it cannot name at the op spec
 * it keeps the deps of `op` and no errors entry, so the repair stage adds what tsc reports. Any other core combinator
 * call states nothing: `ReturnType<typeof all>` of a generic function erases its type arguments, so naming it would
 * declare the wrong deps. With a `site` (see `queryOf`), an entry that names something declared inside it is dropped
 * the same way (T-1395): a recover keeps the deps of `op` when those are in scope, any other call keeps no entry, so
 * an out-of-scope name is never written and repair adds what tsc reports. `hoisted` names a local of `site` that a later
 * rewrite moves to module level (migrate-cache's memo hoist), which may be written. Undefined when the callee is not a
 * path.
 */
export function callSpecOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
  hoisted?: ReadonlySet<string>,
): CallSpec | undefined {
  const core = coreOf(node['callee']);
  const args = node['arguments'] as Args;
  const recovering = core !== undefined && RECOVERING.has(core);
  const recovered = recovering
    ? scopedParts(recoveredParts(core, args, coreOf, text), site, hoisted)
    : undefined;
  if (recovered !== undefined) return recovered;
  const raw = readQuery(node, coreOf, text);
  const query = scopedAt(raw, site, hoisted);
  if (query !== undefined) return { error: `ErrorOf<${query}>`, deps: `Deps<${query}>` };
  if (raw === undefined && (core === undefined || !COMBINATORS.has(core))) return undefined;
  const inner = recovering ? scopedAt(innerQuery(args, coreOf, text), site, hoisted) : undefined;
  return { error: '', deps: inner === undefined ? undefined : `Deps<${inner}>` };
}
