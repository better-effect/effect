import type { NodeRecord } from '../../kit/ast.ts';
import { asNode, entityPath, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import { durationToMs } from '../../kit/duration.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { depKey } from '../../kit/names.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import type { ContextMember } from '../../kit/text.ts';
import { callSpecOf, effectFormOf } from '../migrate-combinators/suggest.ts';
import type { BodyEnv } from './body-env.ts';
import { CONTEXT_NAMES, bodyLocals, capitalised } from './body-locals.ts';
import { topYields } from './body-walk.ts';
import { cacheFlatMapQuery, generatorMemoRead } from './cache-read.ts';
import { classifyCallee } from './callee.ts';
import { failureStatementRange } from './failure.ts';
import { hoistedMemos } from './hoisted-memos.ts';
import { calledText, inlineOpSpec } from './operand-text.ts';
import { newState } from './spec.ts';
import type { SpecState } from './spec.ts';
import { serviceMember, serviceOperand } from './yield-shapes.ts';

/** Rewrite of the single argument of an Effect constructor call, or undefined when it has none. */
type EffectLeaf = (value: NodeRecord, parent: NodeRecord | undefined) => string | undefined;

/** Rewrites the nodes of a generator body into the body of an op. */
export class Renderer {
  readonly state: SpecState = newState();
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
    for (const yieldNode of topYields(node)) {
      const statement = failureStatementRange(yieldNode, this.env);
      const [from, to] = statement ?? rangeOf(yieldNode);
      out += source.slice(position, from) + (statement === undefined ? '' : 'return ');
      out += this.yielded(yieldNode);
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

  private yielded(yieldNode: NodeRecord): string {
    const operand = yieldNode['argument'] as NodeRecord;
    const parent = parentOf(yieldNode);
    const out = this.operand(operand, parent);
    if (out !== undefined) return out;
    this.rejected.push(yieldNode);
    return this.text(yieldNode);
  }

  /** A memo read is the memoised function itself (not an op): the plain name, no spec ref (T-1261). */
  private memoRead(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const name = operand['type'] === 'Identifier' ? identifierName(operand) : undefined;
    if (name === undefined || !this.env.memos.has(name)) return undefined;
    const local =
      parent?.['type'] === 'VariableDeclarator' ? identifierName(parent['id']) : undefined;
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
    const id = parent?.['type'] === 'VariableDeclarator' ? identifierName(parent['id']) : undefined;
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
    const owner = this.state.serviceVars.get(identifierName(callee['object']) ?? '');
    const name = identifierName(callee['property']);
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
    if (!isEmitted(identifierName(callee['callee']), 'op')) return undefined;
    const spec = inlineOpSpec(this.env.sourceCode, call);
    const text = this.node(call);
    this.state.context.add('use');
    this.state.refs.push({ error: spec.errors ?? '', deps: spec.deps, operand: undefined });
    return `await ${this.m('use')}(${text})`;
  }

  /** The memo a body local is bound to, by the name of `node`; a hoisted local is one too (T-1414). */
  private boundMemo(node: unknown): string | undefined {
    const name = identifierName(node) ?? '';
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
    const name = identifierName(callee);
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
