import { isFunction, isRecord } from '@better-effect/kernel/guards';
import type { ESLint, Rule, Scope } from 'eslint';

const CASE_PACKAGE = '@rstest/core';
const CASE_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const CONDITION_NAMES: readonly string[] = Object.freeze(['skipIf', 'runIf']);
const BODY_RULE = 'expect-expect';
const ERASED_TYPES: readonly string[] = Object.freeze([
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);
const FUNCTION_TYPES: readonly string[] = Object.freeze([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

interface RulePlugin {
  readonly rules: Readonly<Record<string, Rule.RuleModule>>;
}

type AstNode = Readonly<Record<string, unknown>>;

interface Place {
  readonly holder: AstNode;
  readonly key: 'callee' | 'object';
}

interface PlainLink extends Place {
  readonly written: AstNode;
  readonly plain: AstNode;
}

const isRuleContext = (value: unknown): value is Rule.RuleContext =>
  isRecord(value) && 'sourceCode' in value && 'report' in value;

function isCaseImport(definition: Scope.Definition): boolean {
  if (definition.type !== 'ImportBinding') return false;
  const { node, parent } = definition;
  if (parent.source.value !== CASE_PACKAGE || node.type !== 'ImportSpecifier') return false;
  return node.imported.type === 'Identifier' && CASE_NAMES.includes(node.imported.name);
}

function placeOf(node: AstNode): Place | undefined {
  const { parent: holder } = node;
  if (!isRecord(holder)) return undefined;
  if (holder['type'] === 'CallExpression' && holder['callee'] === node) {
    return { holder, key: 'callee' };
  }
  const isObject = holder['type'] === 'MemberExpression' && holder['object'] === node;
  return isObject ? { holder, key: 'object' } : undefined;
}

function withoutTypes(node: unknown): unknown {
  if (!isRecord(node) || !ERASED_TYPES.some((type) => type === node['type'])) return node;
  return withoutTypes(node['expression']);
}

function memberName(property: unknown): unknown {
  const node = withoutTypes(property);
  if (!isRecord(node)) return undefined;
  const { name, quasis, value } = node;
  const parts: readonly unknown[] = Array.isArray(quasis) ? quasis : [];
  const [text] = parts;
  if (parts.length !== 1 || !isRecord(text)) return name ?? value;
  return isRecord(text['value']) ? text['value']['cooked'] : undefined;
}

function conditionCallOf({ holder, key }: Place): AstNode | undefined {
  const { parent, property } = holder;
  if (key !== 'object' || !isRecord(parent)) return undefined;
  const name = memberName(property);
  const isCondition = CONDITION_NAMES.some((condition) => condition === name);
  return isCondition && parent['callee'] === holder ? parent : undefined;
}

function usesOf(variables: readonly Scope.Variable[]): readonly AstNode[] {
  return variables
    .flatMap(({ references }) => references.map(({ identifier }): unknown => identifier))
    .filter(isRecord);
}

function aliasUses(call: unknown, variables: readonly Scope.Variable[]): readonly AstNode[] {
  const isAlias = (definition: Scope.Definition): boolean =>
    definition.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    definition.node.id === definition.name &&
    definition.node.init === call;
  return usesOf(variables.filter(({ defs }) => defs.some(isAlias)));
}

function plainAt(plain: AstNode, use: AstNode): AstNode {
  const located: unknown = Object.create(plain, { loc: { value: use['loc'] } });
  return isRecord(located) ? located : plain;
}

function linksFrom(
  use: AstNode,
  plain: AstNode,
  variables: readonly Scope.Variable[],
): readonly PlainLink[] {
  const place = placeOf(use);
  if (place === undefined) {
    if (use === plain) return [];
    return aliasUses(use, variables).flatMap((alias) =>
      linksFrom(alias, plainAt(plain, alias), variables),
    );
  }
  const call = conditionCallOf(place);
  if (call !== undefined) return linksFrom(call, plain, variables);
  const { holder, key } = place;
  const links = use === plain ? [] : [{ holder, key, written: use, plain }];
  return key === 'callee' ? links : [...links, ...linksFrom(holder, holder, variables)];
}

function conditionalLinks({ sourceCode }: Rule.RuleContext): readonly PlainLink[] {
  const variables = sourceCode.scopeManager.scopes.flatMap((scope) => scope.variables);
  const cases = variables.filter(({ defs }) => defs.some(isCaseImport));
  return usesOf(cases).flatMap((use) => linksFrom(use, use, variables));
}

function caseOf(node: unknown, links: readonly PlainLink[]): unknown {
  const link = links.find(({ key, plain }) => key === 'callee' && plain === node);
  if (link !== undefined) return link.holder;
  return isRecord(node) ? node['parent'] : undefined;
}

function ownUses(node: unknown, variables: readonly Scope.Variable[]): readonly AstNode[] {
  const isOwn = (definition: Scope.Definition): boolean =>
    definition.type === 'FunctionName' && definition.node === node;
  return usesOf(variables.filter(({ defs }) => defs.some(isOwn)));
}

function functionUses({ sourceCode }: Rule.RuleContext): ReadonlySet<unknown> {
  const variables = sourceCode.scopeManager.scopes.flatMap((scope) => scope.variables);
  const isNamed = ({ defs }: Scope.Variable): boolean =>
    defs.some(({ type }) => type === 'FunctionName');
  return new Set<unknown>(usesOf(variables.filter(isNamed)));
}

function bodyCandidates(call: unknown, functions: ReadonlySet<unknown>): readonly unknown[] {
  const written: unknown = isRecord(call) ? call['arguments'] : undefined;
  const parts: readonly unknown[] = Array.isArray(written) ? written.slice(1) : [];
  const values = parts.map((part) => withoutTypes(part));
  const isFunctionValue = (value: unknown): boolean =>
    functions.has(value) ||
    (isRecord(value) && FUNCTION_TYPES.some((type) => type === value['type']));
  const at = values.findIndex(isFunctionValue);
  return at === -1 ? values : values.slice(at, at + 1);
}

function withBodyUses(variable: Scope.Variable, functions: ReadonlySet<unknown>): Scope.Variable {
  const isBodyUse = ({ identifier }: Scope.Reference): boolean => {
    const use: unknown = identifier;
    return isRecord(use) && bodyCandidates(use['parent'], functions).includes(use);
  };
  return { ...variable, references: variable.references.filter(isBodyUse) };
}

function assertedBodyContext(
  context: Rule.RuleContext,
  links: readonly PlainLink[],
): Rule.RuleContext {
  const { sourceCode } = context;
  const bodies = new Set<unknown>();
  const functions = functionUses(context);
  const getDeclaredVariables: typeof sourceCode.getDeclaredVariables = (node) => {
    const variables = sourceCode.getDeclaredVariables(node);
    for (const use of ownUses(node, variables)) bodies.add(use);
    return variables.map((variable) => withBodyUses(variable, functions));
  };
  const report = (descriptor: Rule.ReportDescriptor): void => {
    const call = 'node' in descriptor ? caseOf(descriptor.node, links) : undefined;
    if (bodyCandidates(call, functions).some((part) => bodies.has(part))) return;
    context.report(descriptor);
  };
  const recording: unknown = Object.create(sourceCode, {
    getDeclaredVariables: { value: getDeclaredVariables },
  });
  const derived: unknown = Object.create(context, {
    report: { value: report },
    sourceCode: { value: recording },
  });
  return isRuleContext(derived) ? derived : context;
}

function plainListeners(
  listeners: Rule.RuleListener,
  links: readonly PlainLink[],
): Rule.RuleListener {
  const entries: readonly (readonly [string, unknown])[] = Object.entries(listeners);
  return Object.fromEntries(
    entries.map(([selector, listener]) => [
      selector,
      (...parts: readonly unknown[]): void => {
        if (!isFunction(listener)) return;
        for (const { holder, key, plain } of links) Reflect.set(holder, key, plain);
        try {
          Reflect.apply(listener, undefined, parts);
        } finally {
          for (const { holder, key, written } of links) Reflect.set(holder, key, written);
        }
      },
    ]),
  );
}

function readingConditionalCases(name: string, rule: Rule.RuleModule): Rule.RuleModule {
  return {
    ...rule,
    create: (context) => {
      const links = conditionalLinks(context);
      const read = name === BODY_RULE ? assertedBodyContext(context, links) : context;
      const listeners = rule.create(read);
      return links.length === 0 ? listeners : plainListeners(listeners, links);
    },
  };
}

export function withConditionalCases(plugin: RulePlugin): ESLint.Plugin {
  const rules = Object.entries(plugin.rules).map(([name, rule]): [string, Rule.RuleModule] => [
    name,
    readingConditionalCases(name, rule),
  ]);
  return { ...plugin, rules: Object.fromEntries(rules) };
}
