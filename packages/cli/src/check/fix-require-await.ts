import { causeOf, panic, run } from '@better-effect/core';
import type { AST, Rule, Scope, SourceCode } from 'eslint';
import { plugin as typescriptPlugin } from 'typescript-eslint';
import type { FixGenerator } from './fix.ts';
import {
  LEFT_NOT_ALLOW_LISTED,
  LEFT_NOT_AN_ARROW,
  LEFT_NOT_A_SINGLE_RETURN,
  LEFT_PROMISE_HIDDEN,
  REQUIRE_AWAIT_RULE,
  editFilesOf,
  hasCommentIn,
  leftPlan,
  planAt,
  resolveVariable,
  siteLinter,
  siteOfRule,
  terminatorAt,
  testFilesOf,
} from './fix-sites.ts';
import type { FixPlanRecord, LeftPlan, SitePosition, TextEdit } from './fix-sites.ts';

type EsNode = Parameters<SourceCode['getScope']>[0];

type ArrowNode = Parameters<NonNullable<Rule.RuleListener['ArrowFunctionExpression']>>[0];

type ObjectNode = Extract<EsNode, { readonly type: 'ObjectExpression' }>;

type ArrowPlan = { readonly kind: 'rewrite'; readonly edit: TextEdit } | LeftPlan;

type ArrowRecord = FixPlanRecord<ArrowPlan>;

const TYPESCRIPT_PLUGIN = '@typescript-eslint';

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/arrows`;

const ARROW_TOKEN = '=>';

const PROMISE = 'Promise';

const PROMISE_RESOLVE = `${PROMISE}.resolve`;

const UNDEFINED_NAME = 'undefined';

function isArrowToken(token: { readonly type: string; readonly value: string }): boolean {
  return token.type === 'Punctuator' && token.value === ARROW_TOKEN;
}

function isLocalValue(variable: Scope.Variable): boolean {
  const definition = variable.defs[0];
  if (definition === undefined) return false;
  if (definition.type === 'Parameter') return true;
  return definition.type === 'Variable' && definition.parent.kind === 'const';
}

function isAllowedIdentifier(name: string, node: EsNode, sourceCode: SourceCode): boolean {
  const variable = resolveVariable(sourceCode.getScope(node), name);
  if (variable === undefined || variable.defs.length === 0) return name === UNDEFINED_NAME;
  return isLocalValue(variable);
}

function isAllowedProperty(
  property: ObjectNode['properties'][number],
  sourceCode: SourceCode,
): boolean {
  if (property.type !== 'Property') return false;
  if (property.kind !== 'init' || property.method || property.computed) return false;
  return isAllowed(property.value, sourceCode);
}

function isAllowed(node: EsNode, sourceCode: SourceCode): boolean {
  if (node.type === 'Literal') return !('regex' in node);
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0;
  if (node.type === 'Identifier') return isAllowedIdentifier(node.name, node, sourceCode);
  if (node.type === 'ArrayExpression') {
    return node.elements.every((element) => element !== null && isAllowed(element, sourceCode));
  }
  if (node.type === 'ObjectExpression') {
    return node.properties.every((property) => isAllowedProperty(property, sourceCode));
  }
  return false;
}

function returnedValue(node: ArrowNode): { readonly value: EsNode | undefined } | undefined {
  const { body } = node;
  if (body.type !== 'BlockStatement') return { value: body };
  const [only] = body.body;
  if (body.body.length !== 1 || only?.type !== 'ReturnStatement') return undefined;
  return { value: only.argument ?? undefined };
}

function planOf(node: ArrowNode, arrow: AST.Token, sourceCode: SourceCode): ArrowPlan {
  const end = node.range?.[1];
  if (end === undefined) return leftPlan(LEFT_NOT_A_SINGLE_RETURN);
  const returned = returnedValue(node);
  if (returned === undefined || hasCommentIn(sourceCode, arrow.range[1], end)) {
    return leftPlan(LEFT_NOT_A_SINGLE_RETURN);
  }
  const { value } = returned;
  if (value !== undefined && !isAllowed(value, sourceCode)) {
    return leftPlan(LEFT_NOT_ALLOW_LISTED);
  }
  const promise = resolveVariable(sourceCode.getScope(node), PROMISE);
  if (promise !== undefined && promise.defs.length > 0) return leftPlan(LEFT_PROMISE_HIDDEN);
  const argument = value === undefined ? '' : sourceCode.getText(value);
  return {
    kind: 'rewrite',
    edit: {
      start: arrow.range[1],
      end,
      text: ` ${PROMISE_RESOLVE}(${argument})${terminatorAt(sourceCode, end, true)}`,
    },
  };
}

function recorderRule(records: ArrowRecord[]): Rule.RuleModule {
  return {
    meta: { schema: [] },
    create: (context) => ({
      ArrowFunctionExpression: (node) => {
        if (node.async !== true) return;
        const { sourceCode } = context;
        const arrow = sourceCode.getTokenBefore(node.body, { filter: isArrowToken });
        if (arrow === null) return;
        records.push({
          line: arrow.loc.start.line,
          column: arrow.loc.start.column + 1,
          plan: planOf(node, arrow, sourceCode),
        });
      },
    }),
  };
}

function planFor(records: readonly ArrowRecord[], message: SitePosition): ArrowPlan {
  return planAt(records, message) ?? leftPlan(LEFT_NOT_AN_ARROW);
}

export const requireAwaitFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'require-await',
  generate: async (context) => {
    const listed = await run(testFilesOf(context));
    if (listed.kind !== 'ok') return panic(causeOf(listed));
    const files = listed.value;
    if (files.length === 0) return [];
    const records: ArrowRecord[] = [];
    const eslint = siteLinter(context.cwd, {
      plugins: {
        [TYPESCRIPT_PLUGIN]: typescriptPlugin,
        [RECORDER_PLUGIN]: { rules: { arrows: recorderRule(records) } },
      },
      rules: { [REQUIRE_AWAIT_RULE]: 'error', [RECORDER_RULE]: 'error' },
      typed: true,
    });
    return editFilesOf(context, files, {
      eslint,
      records,
      rule: REQUIRE_AWAIT_RULE,
      planFor,
      siteOf: siteOfRule(REQUIRE_AWAIT_RULE),
      editsOf: (plan) => (plan.kind === 'rewrite' ? [plan.edit] : []),
    });
  },
});
