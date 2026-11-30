import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { durationToMs } from '../../kit/duration.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { newState } from './spec.ts';
import type { SpecState } from './spec.ts';
import type { GenSite, SiteLookup } from './site.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Result of analysing one generator site. */
export type Analysis =
  | { readonly kind: 'manual'; readonly nodes: readonly NodeRecord[] }
  | { readonly kind: 'pending' }
  | { readonly kind: 'ok'; readonly state: SpecState; readonly body: string };

/** What the analysis needs from the rule. */
export interface BodyEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  lookup(call: NodeRecord): SiteLookup;
  analyze(call: NodeRecord): Analysis;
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
    case 'MemberExpression': {
      const outer = parentOf(parent);
      return (
        parent['object'] === node &&
        outer !== undefined &&
        isYield(outer) &&
        outer['argument'] === parent &&
        serviceOperand(node['argument']) !== undefined
      );
    }
    default:
      return false;
  }
}

export interface Collected {
  readonly issues: NodeRecord[];
  pending: boolean;
}

/** Shapes inside a generator body that block the rewrite, and whether an inner generator is still pending. */
export function collect(site: GenSite, env: BodyEnv): Collected {
  const found: Collected = { issues: [], pending: false };
  const walk = (node: NodeRecord, thisOk: boolean): void => {
    const type = String(node['type']);
    if (FUNCTIONS.has(type)) {
      if (node['generator'] === true) {
        found.issues.push(node);
        return;
      }
      for (const child of childNodes(node))
        walk(child, type === 'ArrowFunctionExpression' && thisOk);
      return;
    }
    if (type === 'CallExpression') {
      const looked = env.lookup(node);
      if (looked.kind === 'manual') return;
      if (looked.kind === 'site') {
        if (env.analyze(node).kind !== 'manual') found.pending = true;
        return;
      }
    }
    if (type === 'ThisExpression' && thisOk) found.issues.push(node);
    if (type === 'YieldExpression' && (node['delegate'] !== true || !positionOk(node))) {
      found.issues.push(node);
    }
    for (const child of childNodes(node)) walk(child, thisOk);
  };
  walk(site.fn['body'] as NodeRecord, true);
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

/** Spec members declared by the type argument of an inline `op<S>()(...)` operand. */
function inlineOpSpec(source: SourceCode, operand: NodeRecord): { errors?: string; deps?: string } {
  const inner = operand['callee'];
  if (!isRecord(inner)) return {};
  const holder = inner['typeArguments'] ?? inner['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  const literal: unknown = params[0];
  if (!isRecord(literal) || literal['type'] !== 'TSTypeLiteral') return {};
  const spec: { errors?: string; deps?: string } = {};
  for (const member of literal['members'] as readonly NodeRecord[]) {
    const key = nameOf(member['key']);
    const text = memberTypeText(source, member);
    if (text !== undefined && (key === 'errors' || key === 'deps')) spec[key] = text;
  }
  return spec;
}

class Renderer {
  readonly state = newState();
  readonly rejected: NodeRecord[] = [];
  private readonly env: BodyEnv;

  constructor(env: BodyEnv) {
    this.env = env;
  }

  text(node: NodeRecord): string {
    return this.env.sourceCode.getText(asNode(node));
  }

  node(node: NodeRecord): string {
    const [start, end] = rangeOf(node);
    const source = this.env.sourceCode.text;
    let out = '';
    let position = start;
    for (const y of topYields(node)) {
      const [yStart, yEnd] = rangeOf(y);
      out += source.slice(position, yStart) + this.yielded(y);
      position = yEnd;
    }
    return out + source.slice(position, end);
  }

  private use(operand: NodeRecord, error: string, deps: string | undefined): string {
    this.state.context.add('use');
    this.state.refs.push({ error, deps, operand });
    return `await use(${this.text(operand)})`;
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

  private operand(operand: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const state = this.state;
    const klass = serviceOperand(operand);
    if (klass !== undefined) {
      if (parent?.['type'] === 'VariableDeclarator') {
        const id = nameOf(parent['id']);
        if (id !== undefined) state.serviceVars.set(id, klass);
      }
      return `deps.${this.service(klass)}`;
    }
    const member = serviceMember(operand);
    if (member !== undefined) {
      const key = this.service(member.klass);
      state.context.add('use');
      state.refs.push({
        error: `ErrorOf<${member.klass}['${member.member}']>`,
        deps: undefined,
        operand,
      });
      return `await use(deps.${key}.${member.member})`;
    }
    const type = String(operand['type']);
    const callee = type === 'CallExpression' ? operand['callee'] : operand;
    if (isRecord(callee) && callee['type'] === 'MemberExpression' && callee['computed'] !== true) {
      const owner = state.serviceVars.get(nameOf(callee['object']) ?? '');
      const name = nameOf(callee['property']);
      if (owner !== undefined && name !== undefined) {
        return this.use(operand, `ErrorOf<${owner}['${name}']>`, undefined);
      }
    }
    if (type === 'MemberExpression' || type === 'Identifier') {
      const resolved = resolveEffectMember(asNode(operand), this.env.bindings);
      if (resolved?.module === 'Clock' && resolved.member === 'currentTimeMillis') {
        state.context.add('now');
        return 'now()';
      }
    }
    if (type === 'NewExpression') return this.fail(operand, parent);
    if (type !== 'CallExpression') return this.query(operand, operand);
    return this.call(operand, parent);
  }

  private fail(error: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const klass = entityPath(error['callee']);
    if (klass === undefined) return undefined;
    this.state.errorClasses.push(klass);
    this.state.context.add('fail');
    const prefix = parent?.['type'] === 'ExpressionStatement' ? 'return ' : '';
    return `${prefix}fail(${this.node(error)})`;
  }

  private call(call: NodeRecord, parent: NodeRecord | undefined): string | undefined {
    const callee = call['callee'];
    const args = call['arguments'] as readonly NodeRecord[];
    const first = args[0];
    if (isRecord(callee) && callee['type'] === 'CallExpression') {
      if (nameOf(callee['callee']) !== 'op') return undefined;
      const spec = inlineOpSpec(this.env.sourceCode, call);
      this.state.context.add('use');
      this.state.refs.push({ error: spec.errors ?? '', deps: spec.deps, operand: undefined });
      return `await use(${this.text(call)})`;
    }
    const used =
      isRecord(callee) && (callee['type'] === 'MemberExpression' || callee['type'] === 'Identifier')
        ? resolveEffectMember(asNode(callee), this.env.bindings)
        : undefined;
    if (used?.module === 'Effect' && first !== undefined) {
      if (used.member === 'succeed' && args.length === 1) return this.succeed(first, parent);
      if (used.member === 'sync' && args.length === 1) {
        const text = this.text(first);
        return first['type'] === 'Identifier' || first['type'] === 'MemberExpression'
          ? `${text}()`
          : `(${text})()`;
      }
      if (used.member === 'fail' && args.length === 1) {
        if (first['type'] !== 'NewExpression') return undefined;
        const klass = entityPath(first['callee']);
        if (klass === undefined) return undefined;
        this.state.errorClasses.push(klass);
        this.state.context.add('fail');
        return `fail(${this.text(first)})`;
      }
      if (used.member === 'sleep' && args.length === 1) {
        const ms = durationToMs(asNode(first), this.env.bindings, this.env.sourceCode);
        if (ms === undefined) return undefined;
        this.state.context.add('sleep');
        return `await sleep(${ms})`;
      }
    }
    return this.query(call, callee, true);
  }

  private succeed(value: NodeRecord, parent: NodeRecord | undefined): string {
    const text = this.text(value);
    const type = String(value['type']);
    const wrap =
      type === 'SequenceExpression' ||
      type === 'AssignmentExpression' ||
      (parent?.['type'] === 'ExpressionStatement' &&
        (type === 'ObjectExpression' || type === 'FunctionExpression'));
    return wrap ? `(${text})` : text;
  }

  private query(operand: NodeRecord, target: unknown, called = false): string | undefined {
    const path = entityPath(target);
    if (path === undefined) return undefined;
    const subject = called ? `ReturnType<typeof ${path}>` : `typeof ${path}`;
    return this.use(operand, `ErrorOf<${subject}>`, `Deps<${subject}>`);
  }
}

/** Analyses one generator site: manual issues, a pending inner generator, or the rewritten body. */
export function analyzeSite(site: GenSite, env: BodyEnv): Analysis {
  const found = collect(site, env);
  if (found.issues.length > 0) return { kind: 'manual', nodes: found.issues };
  if (found.pending) return { kind: 'pending' };
  const renderer = new Renderer(env);
  const body = renderer.node(site.fn['body'] as NodeRecord);
  if (renderer.rejected.length > 0) return { kind: 'manual', nodes: renderer.rejected };
  return { kind: 'ok', state: renderer.state, body };
}
