import type { SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { durationToMs } from '../../kit/duration.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { depKey } from '../../kit/names.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { callSpecOf, effectFormOf } from '../migrate-combinators/suggest.ts';
import { cacheFlatMapQuery, generatorMemoRead } from './cache-read.ts';
import { failureStatementRange, isFailure } from './failure.ts';
import { classifyCallee } from './callee.ts';
import { hoistedMemos } from './hoisted-memos.ts';
import type { FailureScope } from './failure.ts';
import { newState } from './spec.ts';
import type { SpecState } from './spec.ts';
import type { ContextMember } from '../../kit/text.ts';
import type { GenSite, SiteLookup } from './site.ts';
import type { PipeUse } from '../migrate-pipe.ts';

/** Result of analysing one generator site. */
export type Analysis =
  | { readonly kind: 'manual'; readonly nodes: readonly NodeRecord[] }
  | { readonly kind: 'pending' }
  /** The spec would read a callee that is not an op yet (T-1580): the site keeps its text. */
  | { readonly kind: 'pendingSpec' }
  | { readonly kind: 'ok'; readonly state: SpecState; readonly body: string };

/** What the analysis needs from the rule. */
export interface BodyEnv extends FailureScope {
  /** Names whose `yield*` reads a memoised function: listed by `memoExports` or a same-file cache construction. */
  readonly memos: ReadonlySet<string>;
  /** Imported names that already are ops, as the CLI importer scan reads them; undefined when there is no such scan. */
  readonly opImports: ReadonlySet<string> | undefined;
  lookup(call: NodeRecord): SiteLookup;
  analyze(call: NodeRecord): Analysis;
  /** What the pipe rule makes of a call: a yield operand that is a pipeline has to be unfolded before it is read (T-1403). */
  pipeUse(call: NodeRecord): PipeUse;
}

const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
]);

const SERVICE_NAME = /^[A-Z]/;

/** Name of an identifier node. */
export function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

function isYield(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'YieldExpression';
}

function serviceOperand(node: unknown): string | undefined {
  const name = nameOf(node);
  return name !== undefined && SERVICE_NAME.test(name) ? name : undefined;
}

/** `(yield* Service).member` shape: the service class and the member name. */
function serviceMember(operand: NodeRecord): { klass: string; member: string } | undefined {
  if (operand['type'] !== 'MemberExpression' || operand['computed'] === true) return undefined;
  const object = operand['object'];
  if (!isYield(object) || object['delegate'] !== true) return undefined;
  const klass = serviceOperand(object['argument']);
  const member = nameOf(operand['property']);
  return klass === undefined || member === undefined ? undefined : { klass, member };
}

/** True when a `yield*` sits where its value can be rewritten in place. */
export function positionOk(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'VariableDeclarator':
      return parent['init'] === node;
    case 'AssignmentExpression':
      return parent['right'] === node && parent['operator'] === '=';
    case 'ExpressionStatement':
    case 'ReturnStatement':
      return true;
    case 'MemberExpression':
      return isServiceMemberObject(node, parent);
    default:
      return false;
  }
}

/** True for the `yield* Service` object of `(yield* Service).member` that is itself the operand of a `yield*`. */
function isServiceMemberObject(node: NodeRecord, member: NodeRecord): boolean {
  const outer = parentOf(member);
  return (
    member['object'] === node &&
    outer !== undefined &&
    isYield(outer) &&
    outer['argument'] === member &&
    serviceOperand(node['argument']) !== undefined
  );
}

/**
 * True when a `yield*` sits inside a larger expression (call argument, operand of an operator, object member, ...)
 * where its value is replaced in place (T-1313). A failure operand must end a statement, which then becomes
 * `return fail(...)` (T-1378), and a yield inside another yield's operand is rewritten first (T-1330): the outer
 * operand text is copied with the inner yields already replaced.
 */
export function inlinePositionOk(node: NodeRecord, scope: FailureScope): boolean {
  if (isFailure(node['argument'], scope.bindings)) {
    return failureStatementRange(node, scope) !== undefined;
  }
  if (positionOk(node)) return true;
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (FUNCTIONS.has(String(up['type']))) return true;
  }
  return false;
}

export interface Collected {
  readonly issues: NodeRecord[];
  pending: boolean;
}

/** One walk over a generator body: the environment and what it found so far. */
interface BodyWalk {
  readonly env: BodyEnv;
  readonly found: Collected;
}

/** A `this` where it is still the generator's own, or a `yield` with no in-place rewrite. */
function isBlockingShape(
  node: NodeRecord,
  type: string,
  thisOk: boolean,
  scope: FailureScope,
): boolean {
  if (type === 'ThisExpression') return thisOk;
  return (
    type === 'YieldExpression' && (node['delegate'] !== true || !inlinePositionOk(node, scope))
  );
}

/** True when the walk stops at `call`: a manual shape, or an inner generator site (pending unless it is manual). */
function stopsAtCall(walk: BodyWalk, call: NodeRecord): boolean {
  const looked = walk.env.lookup(call);
  if (looked.kind === 'none') return false;
  if (looked.kind === 'site' && walk.env.analyze(call).kind !== 'manual') walk.found.pending = true;
  return true;
}

/** A nested generator blocks the rewrite; another nested function keeps `this` only when it is an arrow. */
function walkFunction(walk: BodyWalk, fn: NodeRecord, thisOk: boolean): void {
  if (fn['generator'] === true) {
    walk.found.issues.push(fn);
    return;
  }
  for (const child of childNodes(fn)) walkBody(walk, child, thisOk);
}

/**
 * A pipeline in a `yield*` operand is read only after the pipe rule has unfolded it (T-1403): the call that stands in the
 * operand (`pipe(x, f)`, `x.pipe(f)`) has no query of its own, and the generic written from it would name `pipe`.
 * One the pipe rule unfolds anywhere in the operand (not inside a callback) makes the generator pending; one it leaves
 * to the user, when it is the operand itself, has no rewrite.
 */
function walkOperand(walk: BodyWalk, node: NodeRecord, operand: NodeRecord): void {
  if (FUNCTIONS.has(String(node['type']))) return;
  if (node['type'] === 'CallExpression') {
    const use = walk.env.pipeUse(node);
    if (use === 'auto') walk.found.pending = true;
    else if (use === 'manual' && node === operand) walk.found.issues.push(node);
  }
  for (const child of childNodes(node)) walkOperand(walk, child, operand);
}

/** The operand of a `yield*`; undefined for any other node. */
function delegatedOperand(node: NodeRecord): NodeRecord | undefined {
  const operand =
    node['type'] === 'YieldExpression' && node['delegate'] === true ? node['argument'] : undefined;
  return isRecord(operand) ? operand : undefined;
}

function walkBody(walk: BodyWalk, node: NodeRecord, thisOk: boolean): void {
  const type = String(node['type']);
  const operand = delegatedOperand(node);
  if (operand !== undefined) walkOperand(walk, operand, operand);
  if (FUNCTIONS.has(type)) {
    walkFunction(walk, node, type === 'ArrowFunctionExpression' && thisOk);
    return;
  }
  if (type === 'CallExpression' && stopsAtCall(walk, node)) return;
  if (isBlockingShape(node, type, thisOk, walk.env)) walk.found.issues.push(node);
  for (const child of childNodes(node)) walkBody(walk, child, thisOk);
}

/** Shapes inside a generator body that block the rewrite, and whether an inner generator is still pending. */
export function collect(site: GenSite, env: BodyEnv): Collected {
  const found: Collected = { issues: [], pending: false };
  walkBody({ env, found }, site.fn['body'] as NodeRecord, true);
  return found;
}

/** `yield` expressions of a body that are not inside a nested function, in source order. */
export function topYields(node: NodeRecord): NodeRecord[] {
  const out: NodeRecord[] = [];
  const walk = (current: NodeRecord): void => {
    for (const child of childNodes(current)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (isYield(child)) out.push(child);
      else walk(child);
    }
  };
  if (isYield(node)) out.push(node);
  else walk(node);
  return out.sort((a, b) => rangeOf(a)[0] - rangeOf(b)[0]);
}

/** Dotted path of an identifier or non-computed member chain. */
export function entityPath(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = nameOf(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = entityPath(node['object']);
  const property = nameOf(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

function memberTypeText(source: SourceCode, node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const annotation = node['typeAnnotation'];
  const inner = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(inner) ? source.getText(asNode(inner)) : undefined;
}

/** The type literal given as the first type argument of `inner` (`op<{ ... }>`), or undefined. */
function typeLiteralArgument(inner: unknown): NodeRecord | undefined {
  if (!isRecord(inner)) return undefined;
  const holder = inner['typeArguments'] ?? inner['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  const literal: unknown = params[0];
  return isRecord(literal) && literal['type'] === 'TSTypeLiteral' ? literal : undefined;
}

/** Spec members declared by the type argument of an inline `op<S>()(...)` operand. */
function inlineOpSpec(source: SourceCode, operand: NodeRecord): { errors?: string; deps?: string } {
  const literal = typeLiteralArgument(operand['callee']);
  if (literal === undefined) return {};
  const spec: { errors?: string; deps?: string } = {};
  for (const member of literal['members'] as readonly NodeRecord[]) {
    const key = nameOf(member['key']);
    const text = memberTypeText(source, member);
    if (text !== undefined && (key === 'errors' || key === 'deps')) spec[key] = text;
  }
  return spec;
}

/** `text` (the source of `node`) called with no arguments: bare for a name or a member, else parenthesised. */
export function calledText(node: NodeRecord, text: string): string {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
    ? `${text}()`
    : `(${text})()`;
}

const CONTEXT_NAMES: readonly ContextMember[] = [
  'use',
  'fail',
  'deps',
  'signal',
  'now',
  'sleep',
  'random',
];

function patternNames(node: unknown, into: Set<string>): void {
  if (!isRecord(node)) return;
  const name = nameOf(node);
  if (name !== undefined) {
    into.add(name);
    return;
  }
  switch (node['type']) {
    case 'ObjectPattern':
      for (const property of node['properties'] as readonly NodeRecord[]) {
        patternNames(
          property['type'] === 'RestElement' ? property['argument'] : property['value'],
          into,
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of node['elements'] as readonly unknown[]) patternNames(element, into);
      return;
    case 'AssignmentPattern':
      patternNames(node['left'], into);
      return;
    case 'RestElement':
      patternNames(node['argument'], into);
  }
}

/** Names declared by the body itself (not inside nested functions): variables, catch params, function declarations. */
function bodyLocals(body: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      const type = String(child['type']);
      if (type === 'FunctionDeclaration') {
        patternNames(child['id'], names);
        continue;
      }
      if (FUNCTIONS.has(type)) continue;
      if (type === 'VariableDeclarator') patternNames(child['id'], names);
      if (type === 'CatchClause') patternNames(child['param'], names);
      walk(child);
    }
  };
  walk(body);
  return names;
}

function capitalised(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Rewrite of the single argument of an Effect constructor call, or undefined when it has none. */
type EffectLeaf = (value: NodeRecord, parent: NodeRecord | undefined) => string | undefined;

class Renderer {
  readonly state = newState();
  readonly rejected: NodeRecord[] = [];
  /** True once a callee turned out not to be an op yet: the spec would read an unknown (T-1580). */
  calleePending = false;
  private readonly env: BodyEnv;
  /** Body locals bound by `const local = yield* memo`, to the memo name (T-1261). */
  private readonly memoLocals = new Map<string, string>();
  /** Core callees, then `effect` members: an operand still in its Effect form is read as its core form (T-1370). */
  private readonly combinatorOf: CoreCallee;
  /** The generator body: what it declares is out of scope at the op spec, so no spec entry names it (T-1395). */
  private readonly body: NodeRecord;
  /** Body locals migrate-cache moves to module level afterwards: in scope at the op spec (T-1317, T-1399). */
  private readonly hoisted: ReadonlySet<string>;

  constructor(env: BodyEnv, body: NodeRecord) {
    this.env = env;
    this.body = body;
    this.hoisted = hoistedMemos(body, env.bindings);
    const coreOf = coreCalleeOf(env.sourceCode);
    this.combinatorOf = (callee) =>
      coreOf(callee) ?? effectFormOf(effectMemberOf(callee, env.bindings));
    const locals = bodyLocals(body);
    for (const member of CONTEXT_NAMES) {
      if (locals.has(member)) this.state.aliases.set(member, `ctx${capitalised(member)}`);
    }
  }

  /** Name under which a context member is visible in the generated body. */
  private m(member: ContextMember): string {
    return this.state.aliases.get(member) ?? member;
  }

  text(node: NodeRecord): string {
    return this.env.sourceCode.getText(asNode(node));
  }

  /**
   * `node` with every top yield replaced; a failure that ends a statement replaces the whole statement (up to its
   * semicolon) with `return fail(...)` (T-1378).
   */
  node(node: NodeRecord): string {
    const [start, end] = rangeOf(node);
    const source = this.env.sourceCode.text;
    let out = '';
    let position = start;
    for (const y of topYields(node)) {
      const statement = failureStatementRange(y, this.env);
      const [from, to] = statement ?? rangeOf(y);
      out += source.slice(position, from) + (statement === undefined ? '' : 'return ');
      out += this.yielded(y);
      position = to;
    }
    return out + source.slice(position, end);
  }

  private use(operand: NodeRecord, error: string, deps: string | undefined): string {
    const text = this.node(operand);
    this.state.context.add('use');
    this.state.refs.push({ error, deps, operand });
    return `await ${this.m('use')}(${text})`;
  }

  private service(klass: string): string {
    this.state.services.set(depKey(klass), klass);
    this.state.context.add('deps');
    return depKey(klass);
  }

  private yielded(y: NodeRecord): string {
    const operand = y['argument'] as NodeRecord;
    const parent = parentOf(y);
    const out = this.operand(operand, parent);
    if (out !== undefined) return out;
    this.rejected.push(y);
    return this.text(y);
  }

  /** A memo read is the memoised function itself (not an op): the plain name, no spec ref (T-1261). */
  private memoRead(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const name = operand['type'] === 'Identifier' ? nameOf(operand) : undefined;
    if (name === undefined || !this.env.memos.has(name)) return undefined;
    const local = parent?.['type'] === 'VariableDeclarator' ? nameOf(parent['id']) : undefined;
    if (local !== undefined) this.memoLocals.set(local, name);
    return name;
  }

  private operand(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    return (
      this.memoRead(operand, parent) ??
      this.serviceRead(operand, parent) ??
      this.serviceMemberRead(operand) ??
      this.serviceVarRead(operand) ??
      this.clockRead(operand) ??
      this.plainOperand(operand, parent)
    );
  }

  /** `yield* Service` reads the service from the deps (and records the local it is bound to). */
  private serviceRead(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const klass = serviceOperand(operand);
    if (klass === undefined) return undefined;
    const id = parent?.['type'] === 'VariableDeclarator' ? nameOf(parent['id']) : undefined;
    if (id !== undefined) this.state.serviceVars.set(id, klass);
    return `${this.m('deps')}.${this.service(klass)}`;
  }

  /** `yield* (yield* Service).member` uses the member of the service from the deps. */
  private serviceMemberRead(operand: NodeRecord): string | undefined {
    const member = serviceMember(operand);
    if (member === undefined) return undefined;
    const key = this.service(member.klass);
    this.state.context.add('use');
    this.state.refs.push({
      error: `ErrorOf<${member.klass}['${member.member}']>`,
      deps: undefined,
      operand,
    });
    return `await ${this.m('use')}(${this.m('deps')}.${key}.${member.member})`;
  }

  /** `yield* svc.member` / `yield* svc.method(...)` on a local bound to a service is typed from the service. */
  private serviceVarRead(operand: NodeRecord): string | undefined {
    const called = operand['type'] === 'CallExpression';
    const callee = called ? operand['callee'] : operand;
    if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
      return undefined;
    }
    const owner = this.state.serviceVars.get(nameOf(callee['object']) ?? '');
    const name = nameOf(callee['property']);
    if (owner === undefined || name === undefined) return undefined;
    const member = `${owner}['${name}']`;
    return this.use(
      operand,
      called ? `ErrorOf<ReturnType<${member}>>` : `ErrorOf<${member}>`,
      undefined,
    );
  }

  private clockRead(operand: NodeRecord): string | undefined {
    const resolved = effectMemberOf(operand, this.env.bindings);
    if (!isMember(resolved, 'Clock', 'currentTimeMillis')) return undefined;
    this.state.context.add('now');
    return `${this.m('now')}()`;
  }

  /** A failure, a call, an Effect value used as an op, or a query of any other entity. */
  private plainOperand(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const type = String(operand['type']);
    if (type === 'NewExpression') return this.failWith(operand);
    if (type === 'CallExpression') return this.call(operand, parent);
    return effectMemberOf(operand, this.env.bindings) === undefined
      ? this.query(operand, operand)
      : this.use(operand, '', undefined);
  }

  /**
   * `fail(<error>)`, recording the error class; undefined when the class has no plain path. `node` writes the
   * `return` in front, for the statement the failure ends.
   */
  private failWith(error: NodeRecord): string | undefined {
    const klass = entityPath(error['callee']);
    if (klass === undefined) return undefined;
    this.state.errorClasses.push(klass);
    this.state.context.add('fail');
    return `${this.m('fail')}(${this.node(error)})`;
  }

  /** Rewrite of each single-argument Effect constructor that has a direct counterpart. */
  private readonly effectLeaves: ReadonlyMap<string, EffectLeaf> = new Map<string, EffectLeaf>([
    ['succeed', (value, parent) => this.succeed(value, parent)],
    ['sync', (value) => calledText(value, this.text(value))],
    ['fail', (value) => (value['type'] === 'NewExpression' ? this.failWith(value) : undefined)],
    ['sleep', (value) => this.sleep(value)],
  ]);

  /** The leaf rewrite for a single-argument Effect constructor call, or undefined for any other call. */
  private effectLeafOf(
    used: EffectMember | undefined,
    args: readonly NodeRecord[],
  ): EffectLeaf | undefined {
    if (used?.module !== 'Effect' || args.length !== 1) return undefined;
    return this.effectLeaves.get(used.member);
  }

  private sleep(duration: NodeRecord): string | undefined {
    const ms = durationToMs(asNode(duration), this.env.bindings, this.env.sourceCode);
    if (ms === undefined) return undefined;
    this.state.context.add('sleep');
    return `await ${this.m('sleep')}(${ms})`;
  }

  /** `yield* op<S>()(...)`: used as is, contributing the members of its own spec. */
  private inlineOp(call: NodeRecord, callee: NodeRecord): string | undefined {
    if (!isEmitted(nameOf(callee['callee']), 'op')) return undefined;
    const spec = inlineOpSpec(this.env.sourceCode, call);
    const text = this.node(call);
    this.state.context.add('use');
    this.state.refs.push({ error: spec.errors ?? '', deps: spec.deps, operand: undefined });
    return `await ${this.m('use')}(${text})`;
  }

  /** The memo a body local is bound to, by the name of `node`; a hoisted local is one too (T-1414). */
  private boundMemo(node: unknown): string | undefined {
    const name = nameOf(node) ?? '';
    return this.memoLocals.get(name) ?? (this.hoisted.has(name) ? name : undefined);
  }

  /** `Cache.get(local, key)` on a memo-bound local: the memo name. */
  private cacheGetMemo(
    used: EffectMember | undefined,
    args: readonly NodeRecord[],
  ): string | undefined {
    return isMember(used, 'Cache', 'get') && args.length === 2
      ? this.boundMemo(args[0])
      : undefined;
  }

  private call(call: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const callee = call['callee'];
    if (isRecord(callee) && callee['type'] === 'CallExpression') return this.inlineOp(call, callee);
    const args = call['arguments'] as readonly NodeRecord[];
    const used = effectMemberOf(callee, this.env.bindings);
    const leaf = this.effectLeafOf(used, args);
    const first = args[0];
    if (leaf !== undefined && first !== undefined) return leaf(first, parent);
    const memo = this.cacheGetMemo(used, args) ?? generatorMemoRead(call, this.env.bindings);
    if (memo !== undefined) return this.memoCall(memo, call);
    return this.cacheFlatMap(call) ?? this.plainCall(call, callee);
  }

  /** `Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))` fails and needs what the cache lookup does (T-1400). */
  private cacheFlatMap(call: NodeRecord): string | undefined {
    const query = cacheFlatMapQuery(call, this.env.bindings, this.combinatorOf, (node) =>
      this.text(node),
    );
    return query === undefined ? undefined : this.use(call, `ErrorOf<${query}>`, `Deps<${query}>`);
  }

  /**
   * A call of a memo-bound local, or a call typed by the combinator rules: an `effect` member call gets the entries of
   * its core form when it has one (`Effect.forEach`, `Effect.catchTags`, ...), else none.
   */
  private plainCall(call: NodeRecord, callee: unknown): string | undefined {
    const memo = this.boundMemo(callee);
    if (memo !== undefined) return this.memoCall(memo, call);
    const text = (node: NodeRecord): string => this.text(node);
    const known = this.knownCallee(callee, text);
    if (known === 'pending') return this.waitOn(call);
    if (known !== undefined) return this.useErrors(call, known);
    const spec = callSpecOf(call, this.combinatorOf, text, this.body, this.hoisted);
    return spec === undefined ? undefined : this.use(call, spec.error, spec.deps);
  }

  /**
   * The entries of `yield* name(...)` for a callee name that is not an op: its declared error union written out
   * (`R` is `never`), `'pending'` when nothing is known yet, or undefined for the usual type query (T-1580).
   */
  private knownCallee(
    callee: unknown,
    text: (node: NodeRecord) => string,
  ): readonly string[] | 'pending' | undefined {
    const name = nameOf(callee);
    if (name === undefined) return undefined;
    const found = classifyCallee(
      name,
      {
        body: this.body,
        opImports: this.env.opImports,
        isEffectModule: (local) => this.env.bindings.get(local)?.module === 'Effect',
        isEffectCall: (node) =>
          node['type'] === 'CallExpression' &&
          effectMemberOf(node['callee'], this.env.bindings)?.module === 'Effect',
        isOpName: (local) => isEmitted(local, 'op'),
      },
      text,
    );
    if (found.kind === 'query') return undefined;
    return found.kind === 'pending' ? 'pending' : found.errors;
  }

  /** A use whose errors are written out one by one, so a class the body also fails with is listed once. */
  private useErrors(call: NodeRecord, errors: readonly string[]): string {
    const [first = '', ...rest] = errors;
    const out = this.use(call, first, undefined);
    for (const error of rest) this.state.refs.push({ error, deps: undefined, operand: undefined });
    return out;
  }

  /** Marks the site as waiting; the text stays as it is. */
  private waitOn(call: NodeRecord): string {
    this.calleePending = true;
    return this.text(call);
  }

  /** A call of a memo-bound local (`cache(key)` or `Cache.get(cache, key)`) is typed from the memo (T-1261, T-1275). */
  private memoCall(memo: string, call: NodeRecord): string {
    const subject = `ReturnType<typeof ${memo}>`;
    return this.use(call, `ErrorOf<${subject}>`, `Deps<${subject}>`);
  }

  private succeed(value: NodeRecord, parent: NodeRecord | undefined): string {
    const text = this.node(value);
    const type = String(value['type']);
    const wrap =
      type === 'SequenceExpression' ||
      type === 'AssignmentExpression' ||
      (parent?.['type'] === 'ExpressionStatement' &&
        (type === 'ObjectExpression' || type === 'FunctionExpression'));
    return wrap ? `(${text})` : text;
  }

  /** `yield* <path>` is typed from the path; a path rooted at a body local is used with no entry (T-1395). */
  private query(operand: NodeRecord, target: unknown): string | undefined {
    const path = entityPath(target);
    if (path === undefined) return undefined;
    const subject = inScopeAt(`typeof ${path}`, this.body, this.hoisted);
    return subject === undefined
      ? this.use(operand, '', undefined)
      : this.use(operand, `ErrorOf<${subject}>`, `Deps<${subject}>`);
  }
}

/** Analyses one generator site: manual issues, a pending inner generator, or the rewritten body. */
export function analyzeSite(site: GenSite, env: BodyEnv): Analysis {
  const found = collect(site, env);
  if (found.issues.length > 0) return { kind: 'manual', nodes: found.issues };
  if (found.pending) return { kind: 'pending' };
  const renderer = new Renderer(env, site.fn['body'] as NodeRecord);
  const body = renderer.node(site.fn['body'] as NodeRecord);
  if (renderer.rejected.length > 0) return { kind: 'manual', nodes: renderer.rejected };
  if (renderer.calleePending) return { kind: 'pendingSpec' };
  return { kind: 'ok', state: renderer.state, body };
}
