import type { AST, ESLint, Rule, Scope, SourceCode } from 'eslint';
import { plugin as typescriptPlugin } from 'typescript-eslint';
import type { FileEdit, FixContext, FixGenerator, FixSite } from './fix.ts';
import {
  LEFT_NOT_ALLOW_LISTED,
  LEFT_NOT_AN_ARROW,
  LEFT_NOT_A_SINGLE_RETURN,
  REQUIRE_AWAIT_RULE,
  applyEdits,
  hasCommentIn,
  lintSiteFile,
  siteLinter,
  testFilesOf,
} from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';

type EsNode = Parameters<SourceCode['getScope']>[0];

type ArrowNode = Parameters<NonNullable<Rule.RuleListener['ArrowFunctionExpression']>>[0];

type ObjectNode = Extract<EsNode, { readonly type: 'ObjectExpression' }>;

type ArrowPlan =
  | { readonly kind: 'rewrite'; readonly edit: TextEdit }
  | { readonly kind: 'left'; readonly suggestion: string };

interface ArrowRecord {
  readonly line: number;
  readonly column: number;
  readonly plan: ArrowPlan;
}

const TYPESCRIPT_PLUGIN = '@typescript-eslint';

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/arrows`;

const ARROW_TOKEN = '=>';

const PROMISE_RESOLVE = 'Promise.resolve';

const UNDEFINED_NAME = 'undefined';

function left(suggestion: string): ArrowPlan {
  return { kind: 'left', suggestion };
}

function isArrowToken(token: { readonly type: string; readonly value: string }): boolean {
  return token.type === 'Punctuator' && token.value === ARROW_TOKEN;
}

function resolveVariable(scope: Scope.Scope, name: string): Scope.Variable | undefined {
  for (let current: Scope.Scope | null = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
  }
  return undefined;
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
  switch (node.type) {
    case 'Literal':
      return !('regex' in node);
    case 'TemplateLiteral':
      return node.expressions.length === 0;
    case 'Identifier':
      return isAllowedIdentifier(node.name, node, sourceCode);
    case 'ArrayExpression':
      return node.elements.every((element) => element !== null && isAllowed(element, sourceCode));
    case 'ObjectExpression':
      return node.properties.every((property) => isAllowedProperty(property, sourceCode));
    default:
      return false;
  }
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
  if (end === undefined) return left(LEFT_NOT_A_SINGLE_RETURN);
  const returned = returnedValue(node);
  if (returned === undefined || hasCommentIn(sourceCode, arrow.range[1], end)) {
    return left(LEFT_NOT_A_SINGLE_RETURN);
  }
  const { value } = returned;
  if (value !== undefined && !isAllowed(value, sourceCode)) return left(LEFT_NOT_ALLOW_LISTED);
  const argument = value === undefined ? '' : sourceCode.getText(value);
  return {
    kind: 'rewrite',
    edit: { start: arrow.range[1], end, text: ` ${PROMISE_RESOLVE}(${argument})` },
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

function planFor(
  records: readonly ArrowRecord[],
  message: { readonly line: number; readonly column: number },
): ArrowPlan {
  const found = records.find(
    (record) => record.line === message.line && record.column === message.column,
  );
  return found?.plan ?? left(LEFT_NOT_AN_ARROW);
}

function siteOf(file: string, line: number, plan: ArrowPlan): FixSite {
  const base = { file, line, rule: REQUIRE_AWAIT_RULE };
  return plan.kind === 'rewrite'
    ? { ...base, outcome: 'mechanical' }
    : { ...base, outcome: 'left', suggestion: plan.suggestion };
}

async function editOf(
  context: FixContext,
  eslint: ESLint,
  records: ArrowRecord[],
  file: string,
): Promise<FileEdit | undefined> {
  const text = await context.read(file);
  if (text === undefined) return undefined;
  records.length = 0;
  const messages = await lintSiteFile(eslint, context.cwd, file, text);
  const edits: TextEdit[] = [];
  for (const message of messages) {
    if (message.ruleId !== REQUIRE_AWAIT_RULE) continue;
    const plan = planFor(records, message);
    context.site(siteOf(file, message.line, plan));
    if (plan.kind === 'rewrite') edits.push(plan.edit);
  }
  return edits.length === 0 ? undefined : { file, text: applyEdits(text, edits) };
}

export const requireAwaitFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'require-await',
  generate: async (context) => {
    const files = await testFilesOf(context);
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
    const edits: FileEdit[] = [];
    for (const file of files) {
      const edit = await editOf(context, eslint, records, file);
      if (edit !== undefined) edits.push(edit);
    }
    return edits;
  },
});
