import type { NodeRecord } from '../../kit/ast.ts';
import {
  asNode,
  entityPath,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import { isLatchRead } from '../migrate-concurrency/gate-bindings.ts';
import { semaphoreOperand } from '../migrate-concurrency/semaphore.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import { durationToMs } from '../../kit/duration.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { isEmitted, isEmittedCallee } from '../../kit/emitted-names.ts';
import { depKey } from '../../kit/names.ts';
import { randomDrawText } from '../../kit/random-draw.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import type { ContextMember } from '../../kit/text.ts';
import { callSpecOf, effectFormOf, queryOf } from '../migrate-combinators/suggest.ts';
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
import { childOf, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { withTestingBindings } from '../migrate-time/testing-bindings.ts';

const CLOCK_MOVERS: ReadonlySet<string> = new Set(['adjust', 'setTime']);

type EffectLeaf = (value: NodeRecord, parent: NodeRecord | undefined) => string | undefined;

type KnownCallee =
  | { readonly kind: 'errors'; readonly errors: readonly string[] }
  | { readonly kind: 'pending'; readonly name: string };

function contextNameTaken(env: BodyEnv, body: NodeRecord): (name: string) => boolean {
  const locals = new Set(bodyLocals(body));
  const scope = scopeAt(env.sourceCode, body);
  for (const reference of scope?.through ?? []) locals.add(reference.identifier.name);
  return (name) => locals.has(name) || (visibleVariable(scope, name)?.defs.length ?? 0) > 0;
}

function contextAlias(member: ContextMember, taken: (name: string) => boolean): string {
  const base = `ctx${capitalised(member)}`;
  let alias = base;
  for (let counter = 2; taken(alias); counter += 1) alias = `${base}${String(counter)}`;
  return alias;
}

export class Renderer {
  readonly state: SpecState = newState();
  readonly rejected: NodeRecord[] = [];

  readonly waitingCallees = new Set<string>();
  private readonly env: BodyEnv;

  private readonly memoLocals = new Map<string, string>();

  private readonly combinatorOf: CoreCallee;

  private readonly body: NodeRecord;

  private readonly hoisted: ReadonlySet<string>;

  constructor(env: BodyEnv, body: NodeRecord) {
    this.env = env;
    this.body = body;
    this.hoisted = hoistedMemos(body, env.bindings);
    const coreOf = coreCalleeOf(env.sourceCode);
    this.combinatorOf = (callee) =>
      coreOf(callee) ?? effectFormOf(effectMemberOf(callee, env.bindings));
    const taken = contextNameTaken(env, body);
    for (const member of CONTEXT_NAMES) {
      if (taken(member)) this.state.aliases.set(member, contextAlias(member, taken));
    }
  }

  private m(member: ContextMember): string {
    return this.state.aliases.get(member) ?? member;
  }

  text(node: NodeRecord): string {
    return this.env.sourceCode.getText(asNode(node));
  }

  node(node: NodeRecord): string {
    const edits = topYields(node).map((yieldNode) => this.yieldEdit(yieldNode));
    return applyEdits(this.env.sourceCode, rangeOf(node), edits);
  }

  private yieldEdit(yieldNode: NodeRecord): Edit {
    const statement = failureStatementRange(yieldNode, this.env);
    const written = this.yielded(yieldNode);
    return statement === undefined
      ? { range: rangeOf(yieldNode), text: written }
      : { range: statement, text: `return ${written}` };
  }

  private isClockMover(operand: NodeRecord): boolean {
    const { bindings, sourceCode } = this.env;
    const callee = operand['type'] === 'CallExpression' ? operand['callee'] : undefined;
    const used = effectMemberOf(callee, withTestingBindings(bindings, sourceCode.ast));
    return used?.module === 'TestClock' && CLOCK_MOVERS.has(used.member);
  }

  private use(operand: NodeRecord, error: string, deps: string | undefined): string {
    const text = this.node(operand);
    this.state.context.add('use');
    const types = this.isClockMover(operand) ? { error: '', deps: undefined } : { error, deps };
    this.state.refs.push({ ...types, operand });
    return `await ${this.m('use')}(${text})`;
  }

  private service(klass: string): string {
    this.state.services.set(depKey(klass), klass);
    this.state.context.add('deps');
    return depKey(klass);
  }

  private yielded(yieldNode: NodeRecord): string {
    const operand = childOf(yieldNode, 'argument');
    const parent = parentOf(yieldNode);
    if (operand === undefined) {
      this.rejected.push(yieldNode);
      return this.text(yieldNode);
    }
    const out = this.operand(operand, parent);
    if (out !== undefined) return out;
    this.rejected.push(yieldNode);
    return this.text(yieldNode);
  }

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
      this.randomRead(operand) ??
      this.plainOperand(operand, parent)
    );
  }

  private serviceRead(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const klass = serviceOperand(operand);
    if (klass === undefined) return undefined;
    const id = parent?.['type'] === 'VariableDeclarator' ? identifierName(parent['id']) : undefined;
    if (id !== undefined) this.state.serviceVars.set(id, klass);
    return `${this.m('deps')}.${this.service(klass)}`;
  }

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

  private randomRead(operand: NodeRecord): string | undefined {
    const text = randomDrawText(operand, this.env, `${this.m('random')}()`);
    if (text !== undefined) this.state.context.add('random');
    return text;
  }

  private plainOperand(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const type = String(operand['type']);
    if (type === 'NewExpression') return this.failWith(operand);
    if (type === 'CallExpression') return this.call(operand, parent);
    return effectMemberOf(operand, this.env.bindings) === undefined
      ? this.query(operand, operand)
      : this.use(operand, '', undefined);
  }

  private failWith(error: NodeRecord): string | undefined {
    const klass = entityPath(error['callee']);
    if (klass === undefined) return undefined;
    this.state.errorClasses.push(klass);
    this.state.context.add('fail');
    return `${this.m('fail')}(${this.node(error)})`;
  }

  private readonly effectLeaves: ReadonlyMap<string, EffectLeaf> = new Map<string, EffectLeaf>([
    ['succeed', (value, parent) => this.succeed(value, parent)],
    ['sync', (value) => calledText(value, this.text(value))],
    ['fail', (value) => (value['type'] === 'NewExpression' ? this.failWith(value) : undefined)],
    ['sleep', (value) => this.sleep(value)],
  ]);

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

  private inlineOp(call: NodeRecord, callee: NodeRecord): string | undefined {
    if (!isEmittedCallee(this.env.sourceCode, callee['callee'], 'op')) return undefined;
    const spec = inlineOpSpec(this.env.sourceCode, call);
    const text = this.node(call);
    this.state.context.add('use');
    this.state.refs.push({ error: spec.errors ?? '', deps: spec.deps, operand: undefined });
    return `await ${this.m('use')}(${text})`;
  }

  private boundMemo(node: unknown): string | undefined {
    const name = identifierName(node) ?? '';
    return this.memoLocals.get(name) ?? (this.hoisted.has(name) ? name : undefined);
  }

  private cacheGetMemo(
    used: EffectMember | undefined,
    args: readonly NodeRecord[],
  ): string | undefined {
    return isMember(used, 'Cache', 'get') && args.length === 2
      ? this.boundMemo(args[0])
      : undefined;
  }

  private semaphoreText(call: NodeRecord): string | undefined {
    const semaphore = semaphoreOperand(call, this.env);
    if (semaphore?.kind === 'maker') return this.use(call, '', undefined);
    if (semaphore?.kind === 'guard') return this.query(call, semaphore.work);
    return undefined;
  }

  private call(call: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const held = this.semaphoreText(call);
    if (held !== undefined) return held;
    const callee = call['callee'];
    if (isRecord(callee) && callee['type'] === 'CallExpression') return this.inlineOp(call, callee);
    const args = nodesOf(call['arguments']);
    const used = effectMemberOf(callee, this.env.bindings);
    const leaf = this.effectLeafOf(used, args);
    const first = args[0];
    if (leaf !== undefined && first !== undefined) return leaf(first, parent);
    const memo =
      this.cacheGetMemo(used, args) ??
      generatorMemoRead(call, this.env.bindings, this.env.memoNames);
    if (memo !== undefined) return this.memoCall(memo, call);
    return this.cacheFlatMap(call) ?? this.plainCall(call, callee);
  }

  private cacheFlatMap(call: NodeRecord): string | undefined {
    const query = cacheFlatMapQuery(call, this.env.bindings, this.combinatorOf, (node) =>
      this.text(node),
    );
    return query === undefined ? undefined : this.use(call, `ErrorOf<${query}>`, `Deps<${query}>`);
  }

  private plainCall(call: NodeRecord, callee: unknown): string | undefined {
    const memo = this.boundMemo(callee);
    if (memo !== undefined) return this.memoCall(memo, call);
    const text = (node: NodeRecord): string => this.text(node);
    const known = this.knownCallee(callee, text);
    if (known?.kind === 'pending') return this.waitOn(call, known.name);
    if (known !== undefined) return this.useErrors(call, known.errors);
    const spec = callSpecOf(call, this.combinatorOf, text, this.body, this.hoisted);
    if (spec === undefined) return undefined;
    const out = this.use(call, spec.error, spec.deps);
    const rethrown = spec.error === '' ? undefined : this.rethrownError(call);
    if (rethrown !== undefined) {
      this.state.refs.push({ error: rethrown, deps: undefined, operand: undefined });
    }
    return out;
  }

  private rethrownError(call: NodeRecord): string | undefined {
    const used = effectMemberOf(call['callee'], this.env.bindings);
    if (!isMember(used, 'Effect', 'catchTag') && !isMember(used, 'Effect', 'catchTags')) {
      return undefined;
    }
    const [operand] = nodesOf(call['arguments']);
    if (operand === undefined || !this.env.raisesOneErrorClass(operand)) return undefined;
    const query = queryOf(operand, this.combinatorOf, (node) => this.text(node));
    return query === undefined ? undefined : `ErrorOf<${query}>`;
  }

  private knownCallee(
    callee: unknown,
    text: (node: NodeRecord) => string,
  ): KnownCallee | undefined {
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
    return found.kind === 'pending' ? { kind: 'pending', name } : found;
  }

  private useErrors(call: NodeRecord, errors: readonly string[]): string {
    const [first = '', ...rest] = errors;
    const out = this.use(call, first, undefined);
    for (const error of rest) this.state.refs.push({ error, deps: undefined, operand: call });
    return out;
  }

  private waitOn(call: NodeRecord, name: string): string {
    this.waitingCallees.add(name);
    return this.text(call);
  }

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

  private query(operand: NodeRecord, target: unknown): string | undefined {
    if (isLatchRead(operand, this.env)) return this.use(operand, '', undefined);
    const path = entityPath(target);
    if (path === undefined) return undefined;
    const subject = inScopeAt(`typeof ${path}`, this.body, this.hoisted);
    return subject === undefined
      ? this.use(operand, '', undefined)
      : this.use(operand, `ErrorOf<${subject}>`, `Deps<${subject}>`);
  }
}
