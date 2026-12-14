import { isRecord, literalOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { CliMember, CliModule, TreeScope } from './bindings.ts';
import { argumentsOf, cliCallMember, cliMemberOf, markBad, markUsed, textOf } from './bindings.ts';

export type ArgType = 'string' | 'boolean' | 'enum' | 'positional';

export interface ArgModel {
  readonly name: string;
  readonly type: ArgType;
  readonly options: readonly string[];
  readonly valueType: string;
  readonly defaultText: string | undefined;
  readonly description: string | undefined;
  readonly alias: string | undefined;
}

interface Draft {
  readonly module: 'Flag' | 'Argument';
  readonly type: ArgType;
  readonly name: string;
  readonly options: readonly string[];
  readonly valueType: string;
  readonly defaultText?: string;
  readonly description?: string;
  readonly alias?: string;
}

const WRAPPERS: ReadonlySet<string> = new Set(['withDescription', 'withAlias', 'withDefault']);

function isPipeCall(callee: NodeRecord): boolean {
  return callee['type'] === 'MemberExpression' && nameOf(callee['property']) === 'pipe';
}

function nameOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  return typeof node['name'] === 'string' ? node['name'] : undefined;
}

function isLiteralNode(node: NodeRecord): boolean {
  return node['type'] === 'Literal';
}

const CONSTRUCTORS: ReadonlyMap<string, ArgType> = new Map([
  ['Flag.String', 'string'],
  ['Flag.Boolean', 'boolean'],
  ['Flag.Literals', 'enum'],
  ['Argument.String', 'positional'],
]);

const ARITY: Readonly<Record<ArgType, number>> = Object.freeze({
  string: 1,
  boolean: 1,
  enum: 2,
  positional: 1,
});

function optionsOf(scope: TreeScope, node: NodeRecord | undefined): readonly string[] | undefined {
  if (node?.['type'] !== 'ArrayExpression') return undefined;
  const elements = nodesOf(node['elements']);
  if (elements.length === 0 || elements.some((element) => literalOf(element) === undefined)) {
    return undefined;
  }
  return elements.map((element) => textOf(scope, element));
}

function constructorDraft(
  scope: TreeScope,
  call: NodeRecord,
  use: CliMember,
  args: readonly NodeRecord[],
): Draft | undefined {
  const type = CONSTRUCTORS.get(`${use.module}.${use.member}`);
  const name = literalOf(args[0]);
  if (type === undefined || name === undefined || args.length !== ARITY[type]) {
    markBad(scope, call);
    return undefined;
  }
  const options = type === 'enum' ? optionsOf(scope, args[1]) : [];
  if (options === undefined) {
    markBad(scope, call);
    return undefined;
  }
  return built(scope, call, use.module === 'Argument' ? 'Argument' : 'Flag', type, {
    name,
    options,
  });
}

function built(
  scope: TreeScope,
  call: NodeRecord,
  module: 'Flag' | 'Argument',
  type: ArgType,
  base: { readonly name: string; readonly options: readonly string[] },
): Draft {
  markUsed(scope, call);
  const valueType = valueTypeOf(type, base.options);
  return { module, type, name: base.name, options: base.options, valueType };
}

function valueTypeOf(type: ArgType, options: readonly string[]): string {
  if (type === 'boolean') return 'boolean';
  if (type === 'enum') return options.join(' | ');
  return 'string';
}

function applyWrapper(
  scope: TreeScope,
  base: Draft,
  use: CliMember,
  value: NodeRecord,
  call: NodeRecord,
): Draft | undefined {
  if (use.module !== base.module || !WRAPPERS.has(use.member)) {
    markBad(scope, call);
    return undefined;
  }
  const text = textOf(scope, value);
  const literal = literalOf(value) !== undefined;
  markUsed(scope, call);
  if (use.member === 'withDescription' && literal) return { ...base, description: text };
  if (use.member === 'withAlias' && literal && base.module === 'Flag') {
    return { ...base, alias: text };
  }
  if (use.member === 'withDefault' && isLiteralNode(value)) return { ...base, defaultText: text };
  markBad(scope, call);
  return undefined;
}

function pipeDraft(scope: TreeScope, node: NodeRecord, callee: NodeRecord): Draft | undefined {
  const object = callee['object'];
  if (!isRecord(object)) {
    markBad(scope, node);
    return undefined;
  }
  const base = draftOf(scope, object);
  if (base === undefined) return undefined;
  let current: Draft | undefined = base;
  for (const step of argumentsOf(node)) {
    const use = stepMember(scope, step);
    const first = argumentsOf(step)[0];
    if (use === undefined || first === undefined || current === undefined) {
      markBad(scope, step);
      return undefined;
    }
    current = applyWrapper(scope, current, use, first, step);
  }
  return current;
}

function stepMember(scope: TreeScope, step: NodeRecord): CliMember | undefined {
  if (step['type'] !== 'CallExpression' || argumentsOf(step).length !== 1) return undefined;
  return cliCallMember(step, scope.bindings);
}

export function draftOf(scope: TreeScope, node: NodeRecord): Draft | undefined {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    markBad(scope, node);
    return undefined;
  }
  const callee = node['callee'];
  if (isPipeCall(callee)) return pipeDraft(scope, node, callee);
  const use = cliMemberOf(callee, scope.bindings);
  if (use === undefined || use.module === 'Command') {
    markBad(scope, node);
    return undefined;
  }
  const args = argumentsOf(node);
  if (use.member === 'String' || use.member === 'Boolean' || use.member === 'Literals') {
    return constructorDraft(scope, node, use, args);
  }
  return wrappedDraft(scope, node, use, args);
}

function wrappedDraft(
  scope: TreeScope,
  node: NodeRecord,
  use: CliMember,
  args: readonly NodeRecord[],
): Draft | undefined {
  const [first, value] = args;
  if (
    !WRAPPERS.has(use.member) ||
    args.length !== 2 ||
    first === undefined ||
    value === undefined
  ) {
    markBad(scope, node);
    return undefined;
  }
  const base = draftOf(scope, first);
  return base === undefined ? undefined : applyWrapper(scope, base, use, value, node);
}

function argOf(draft: Draft): ArgModel {
  const type: ArgType = draft.type;
  return {
    name: draft.name,
    type,
    options: draft.options,
    valueType: draft.valueType,
    defaultText: draft.defaultText,
    description: draft.description,
    alias: draft.alias,
  };
}

export function flagOf(scope: TreeScope, expression: NodeRecord): ArgModel | undefined {
  const draft = draftOf(scope, expression);
  return draft === undefined ? undefined : argOf(draft);
}

export function moduleOfDraft(draft: Draft): CliModule {
  return draft.module;
}
