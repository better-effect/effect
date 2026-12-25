import { isRecord } from '@better-effect/kernel/guards';
import type { ESLint, Rule, Scope } from 'eslint';

const CASE_PACKAGE = '@rstest/core';
const CASE_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const CONDITION_NAMES: readonly string[] = Object.freeze(['skipIf', 'runIf']);
const CASE_RULES: readonly string[] = Object.freeze(['expect-expect', 'no-standalone-expect']);

interface RulePlugin {
  readonly rules: Readonly<Record<string, Rule.RuleModule>>;
}

const isRuleContext = (value: unknown): value is Rule.RuleContext =>
  isRecord(value) && 'sourceCode' in value && 'report' in value;

function isCaseImport(definition: Scope.Definition): boolean {
  if (definition.type !== 'ImportBinding') return false;
  const { node, parent } = definition;
  if (parent.source.value !== CASE_PACKAGE || node.type !== 'ImportSpecifier') return false;
  return node.imported.type === 'Identifier' && CASE_NAMES.includes(node.imported.name);
}

function isConditionalAlias(definition: Scope.Definition, cases: ReadonlySet<string>): boolean {
  if (definition.type !== 'Variable' || definition.parent.kind !== 'const') return false;
  const { init } = definition.node;
  if (init?.type !== 'CallExpression' || init.callee.type !== 'MemberExpression') return false;
  const { computed, object, property } = init.callee;
  if (computed || object.type !== 'Identifier' || property.type !== 'Identifier') return false;
  return cases.has(object.name) && CONDITION_NAMES.includes(property.name);
}

function conditionalCaseNames(context: Rule.RuleContext): readonly string[] {
  const variables = context.sourceCode.scopeManager.scopes.flatMap((scope) => scope.variables);
  const namesOf = (accepts: (definition: Scope.Definition) => boolean): readonly string[] =>
    variables.filter(({ defs }) => defs.some(accepts)).map(({ name }) => name);
  const cases = new Set(namesOf(isCaseImport));
  const direct = [...cases].flatMap((name) => CONDITION_NAMES.map((part) => `${name}.${part}`));
  return [...direct, ...namesOf((definition) => isConditionalAlias(definition, cases))];
}

function isConditionCallee(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return false;
  const { property } = node;
  if (!isRecord(property)) return false;
  return CONDITION_NAMES.some((name) => property['name'] === name || property['value'] === name);
}

function caseContext(context: Rule.RuleContext): Rule.RuleContext {
  const options: readonly unknown[] = context.options;
  const first = isRecord(options[0]) ? options[0] : {};
  const additionalTestBlockFunctions = conditionalCaseNames(context);
  const report = (descriptor: Rule.ReportDescriptor): void => {
    if ('node' in descriptor && isConditionCallee(descriptor.node)) return;
    context.report(descriptor);
  };
  const derived: unknown = Object.create(context, {
    options: { value: [{ ...first, additionalTestBlockFunctions }] },
    report: { value: report },
  });
  return isRuleContext(derived) ? derived : context;
}

function readingConditionalCases(rule: Rule.RuleModule): Rule.RuleModule {
  return { ...rule, create: (context) => rule.create(caseContext(context)) };
}

export function withConditionalCases(plugin: RulePlugin): ESLint.Plugin {
  const rules = Object.entries(plugin.rules).map(([name, rule]): [string, Rule.RuleModule] => [
    name,
    CASE_RULES.includes(name) ? readingConditionalCases(rule) : rule,
  ]);
  return { ...plugin, rules: Object.fromEntries(rules) };
}
