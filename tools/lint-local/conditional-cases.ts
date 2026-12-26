import { isFunction, isRecord } from '@better-effect/kernel/guards';
import type { ESLint, Rule, Scope } from 'eslint';

const CASE_PACKAGE = '@rstest/core';
const CASE_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const CONDITION_NAMES: readonly string[] = Object.freeze(['skipIf', 'runIf']);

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

function conditionCallOf({ holder, key }: Place): AstNode | undefined {
  const { parent, property } = holder;
  if (key !== 'object' || !isRecord(parent) || !isRecord(property)) return undefined;
  const isCondition = CONDITION_NAMES.some(
    (name) => property['name'] === name || property['value'] === name,
  );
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

function readingConditionalCases(rule: Rule.RuleModule): Rule.RuleModule {
  return {
    ...rule,
    create: (context) => {
      const links = conditionalLinks(context);
      const listeners = rule.create(context);
      return links.length === 0 ? listeners : plainListeners(listeners, links);
    },
  };
}

export function withConditionalCases(plugin: RulePlugin): ESLint.Plugin {
  const rules = Object.entries(plugin.rules).map(([name, rule]): [string, Rule.RuleModule] => [
    name,
    readingConditionalCases(rule),
  ]);
  return { ...plugin, rules: Object.fromEntries(rules) };
}
