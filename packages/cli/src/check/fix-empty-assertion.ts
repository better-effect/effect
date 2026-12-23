import { causeOf, panic, run } from '@better-effect/core';
import type { ESLint, Rule, Scope, SourceCode } from 'eslint';
import { plugin as typescriptPlugin } from 'typescript-eslint';
import type { FileEdit, FixContext, FixGenerator, FixSite } from './fix.ts';
import {
  EMPTY_ASSERTION_RULE,
  LEFT_EMPTY_MUTABLE,
  LEFT_EMPTY_NOT_ARRAY_TYPE,
  LEFT_EMPTY_POSITION,
  LEFT_EMPTY_UNSAFE_HOIST,
  SOURCE_FILE_PATTERNS,
  applyEdits,
  hasCommentIn,
  lintSiteFile,
  resolveVariable,
  siteLinter,
  sourceFilesOf,
} from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';

type Range = readonly [number, number];

interface Location {
  readonly start: { readonly line: number; readonly column: number };
  readonly end: { readonly line: number; readonly column: number };
}

interface Node {
  readonly type: string;
  readonly parent?: Node;
  readonly range?: Range;
  readonly loc?: Location;
  readonly expression?: unknown;
  readonly typeAnnotation?: unknown;
  readonly elements?: readonly unknown[];
  readonly id?: unknown;
  readonly key?: unknown;
  readonly value?: unknown;
  readonly computed?: boolean;
  readonly shorthand?: boolean;
  readonly name?: string;
  readonly operator?: string;
  readonly typeName?: unknown;
  readonly callee?: unknown;
}

interface AssertionNode extends Node {
  readonly type: 'TSAsExpression';
  readonly expression: Node & {
    readonly type: 'ArrayExpression';
    readonly elements: readonly unknown[];
  };
  readonly typeAnnotation: Node;
  readonly range: Range;
  readonly loc: Location;
}

type Plan =
  | { readonly kind: 'rewrite'; readonly edits: readonly TextEdit[] }
  | { readonly kind: 'left'; readonly suggestion: string };

interface RecordOfSite {
  readonly line: number;
  readonly column: number;
  readonly plan: Plan;
}

interface StatementLocation {
  readonly statement: Node;
  readonly caseClause: boolean;
  readonly crossedFunction: boolean;
  readonly unblocked: boolean;
}

const TYPESCRIPT_PLUGIN = '@typescript-eslint';

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/empty-assertions`;

const UNBLOCKED_STATEMENTS: ReadonlySet<string> = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'LabeledStatement',
  'WithStatement',
]);

function isNode(value: unknown): value is Node {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
}

function assertionNodeOf(value: unknown): value is AssertionNode {
  if (!isNode(value) || value.type !== 'TSAsExpression') return false;
  const expression = value.expression;
  const typeAnnotation = value.typeAnnotation;
  return (
    isNode(expression) &&
    expression.type === 'ArrayExpression' &&
    expression.elements !== undefined &&
    isNode(typeAnnotation) &&
    value.range !== undefined &&
    value.loc !== undefined
  );
}

function parentOf(node: Node): Node | undefined {
  return node.parent;
}

function isFunction(node: Node): boolean {
  return (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression' ||
    node.type === 'FunctionDeclaration'
  );
}

function isList(node: Node): boolean {
  return node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'StaticBlock';
}

function isReadonlyArrayType(node: Node): boolean {
  if (node.type !== 'TSTypeOperator' || node.operator !== 'readonly') return false;
  const annotation = node.typeAnnotation;
  return isNode(annotation) && annotation.type === 'TSArrayType';
}

function referenceName(node: Node): string | undefined {
  if (node.type !== 'TSTypeReference') return undefined;
  const typeName = node.typeName;
  return isNode(typeName) && typeName.type === 'Identifier' ? typeName.name : undefined;
}

function arrayTypeOf(node: Node): { readonly readonly: boolean } | undefined {
  if (node.type === 'TSArrayType') return { readonly: false };
  if (isReadonlyArrayType(node)) return { readonly: true };
  const name = referenceName(node);
  if (name === 'Array') return { readonly: false };
  return name === 'ReadonlyArray' ? { readonly: true } : undefined;
}

function arrayExpression(node: AssertionNode): boolean {
  return node.expression.elements.length === 0;
}

function statementOf(node: Node): StatementLocation | undefined {
  let current = node;
  let caseClause = false;
  let crossedFunction = false;
  let unblocked = true;
  for (;;) {
    const parent = parentOf(current);
    if (parent === undefined) return undefined;
    if (isFunction(parent)) crossedFunction = true;
    if (parent.type === 'SwitchCase') caseClause = true;
    if (UNBLOCKED_STATEMENTS.has(parent.type)) unblocked = false;
    if (isList(parent)) return { statement: current, caseClause, crossedFunction, unblocked };
    current = parent;
  }
}

function statementIndent(sourceCode: SourceCode, statement: Node): string | undefined {
  const range = statement.range;
  if (range === undefined) return undefined;
  const lineStart = sourceCode.text.lastIndexOf('\n', range[0] - 1) + 1;
  const prefix = sourceCode.text.slice(lineStart, range[0]);
  if (!/^[\t ]*$/u.test(prefix)) return undefined;
  const lineEnd = sourceCode.text.indexOf('\n', range[1]);
  const rest = sourceCode.text.slice(range[1], lineEnd < 0 ? sourceCode.text.length : lineEnd);
  return /^[\t ]*\r?$/u.test(rest) ? prefix : undefined;
}

function hasSuperCall(node: Node, statement: Node): boolean {
  for (let current: Node | undefined = node; current !== undefined; current = parentOf(current)) {
    const callee = current.callee;
    if (current.type === 'CallExpression' && isNode(callee) && callee.type === 'Super') return true;
    if (current === statement) return false;
  }
  return false;
}

function scopeAt(sourceCode: SourceCode, node: Node): Scope.Scope | undefined {
  const range = node.range;
  if (range === undefined) return undefined;
  let best: Scope.Scope | undefined;
  let bestSize = Number.POSITIVE_INFINITY;
  for (const scope of sourceCode.scopeManager.scopes) {
    const blockRange = scope.block.range;
    if (blockRange === undefined || blockRange[0] > range[0] || blockRange[1] < range[1]) {
      continue;
    }
    const size = blockRange[1] - blockRange[0];
    if (size < bestSize) {
      best = scope;
      bestSize = size;
    }
  }
  return best;
}

function safeToHoist(
  node: AssertionNode,
  statement: Node,
  found: StatementLocation,
  name: string,
  sourceCode: SourceCode,
  used: ReadonlySet<string>,
): boolean {
  const scope = scopeAt(sourceCode, statement);
  return (
    !found.caseClause &&
    !found.crossedFunction &&
    found.unblocked &&
    !hasSuperCall(node, statement) &&
    !hasCommentIn(sourceCode, node.range[0], node.range[1]) &&
    statementIndent(sourceCode, statement) !== undefined &&
    scope !== undefined &&
    resolveVariable(scope, name) === undefined &&
    !used.has(name)
  );
}

function hoistPlan(
  node: AssertionNode,
  typeText: string,
  propertyKey: string,
  sourceCode: SourceCode,
  namesByStatement: Map<Node, Set<string>>,
): Plan {
  const found = statementOf(node);
  if (found === undefined) return left(LEFT_EMPTY_UNSAFE_HOIST);
  const { statement } = found;
  const name = `empty${propertyKey[0]?.toUpperCase() ?? ''}${propertyKey.slice(1)}`;
  const used = namesByStatement.get(statement) ?? new Set<string>();
  const indent = statementIndent(sourceCode, statement);
  if (!safeToHoist(node, statement, found, name, sourceCode, used) || indent === undefined) {
    return left(LEFT_EMPTY_UNSAFE_HOIST);
  }
  const range = statement.range;
  if (range === undefined) return left(LEFT_EMPTY_UNSAFE_HOIST);
  const newline = sourceCode.text.includes('\r\n') ? '\r\n' : '\n';
  used.add(name);
  namesByStatement.set(statement, used);
  return {
    kind: 'rewrite',
    edits: [
      { start: node.range[0], end: node.range[1], text: name },
      {
        start: range[0],
        end: range[0],
        text: `const ${name}: ${typeText} = [];${newline}${indent}`,
      },
    ],
  };
}

function declaratorPlan(node: AssertionNode, parent: Node, typeText: string): Plan | undefined {
  const id = parent.id;
  if (!isNode(id) || id.type !== 'Identifier' || id.typeAnnotation != null) return undefined;
  const idRange = id.range;
  if (idRange === undefined) return left(LEFT_EMPTY_POSITION);
  return {
    kind: 'rewrite',
    edits: [
      { start: node.range[0], end: node.range[1], text: '[]' },
      { start: idRange[1], end: idRange[1], text: `: ${typeText}` },
    ],
  };
}

function propertyPlan(
  node: AssertionNode,
  parent: Node,
  typeText: string,
  arrayType: { readonly readonly: boolean },
  sourceCode: SourceCode,
  namesByStatement: Map<Node, Set<string>>,
): Plan {
  if (parent.value !== node) return left(LEFT_EMPTY_POSITION);
  const key = parent.key;
  if (
    !isNode(key) ||
    key.type !== 'Identifier' ||
    parent.computed === true ||
    parent.shorthand === true ||
    key.name === undefined
  ) {
    return left(LEFT_EMPTY_UNSAFE_HOIST);
  }
  if (!arrayType.readonly) return left(LEFT_EMPTY_MUTABLE);
  return hoistPlan(node, typeText, key.name, sourceCode, namesByStatement);
}

function planOf(
  node: AssertionNode,
  sourceCode: SourceCode,
  namesByStatement: Map<Node, Set<string>>,
): Plan {
  if (!arrayExpression(node)) return left(LEFT_EMPTY_POSITION);
  const typeText = sourceCode.text.slice(
    node.typeAnnotation.range?.[0],
    node.typeAnnotation.range?.[1],
  );
  const arrayType = arrayTypeOf(node.typeAnnotation);
  if (arrayType === undefined) return left(LEFT_EMPTY_NOT_ARRAY_TYPE);
  const parent = parentOf(node);
  if (parent?.type === 'VariableDeclarator') {
    const declarator = declaratorPlan(node, parent, typeText);
    if (declarator !== undefined) return declarator;
  }
  return parent?.type === 'Property'
    ? propertyPlan(node, parent, typeText, arrayType, sourceCode, namesByStatement)
    : left(LEFT_EMPTY_POSITION);
}

function recorderRule(records: RecordOfSite[]): Rule.RuleModule {
  return {
    meta: { schema: [] },
    create: (context) => {
      const namesByStatement = new Map<Node, Set<string>>();
      return {
        TSAsExpression: (unknownNode: unknown) => {
          if (!assertionNodeOf(unknownNode) || !arrayExpression(unknownNode)) return;
          records.push({
            line: unknownNode.loc.start.line,
            column: unknownNode.loc.start.column + 1,
            plan: planOf(unknownNode, context.sourceCode, namesByStatement),
          });
        },
      };
    },
  };
}

function planFor(
  records: readonly RecordOfSite[],
  message: { readonly line: number; readonly column: number },
): Plan | undefined {
  return records.find((record) => record.line === message.line && record.column === message.column)
    ?.plan;
}

function left(suggestion: string): Plan {
  return { kind: 'left', suggestion };
}

function siteOf(file: string, line: number, plan: Plan): FixSite {
  const base = { file, line, rule: EMPTY_ASSERTION_RULE };
  return plan.kind === 'rewrite'
    ? { ...base, outcome: 'mechanical' }
    : { ...base, outcome: 'left', suggestion: plan.suggestion };
}

async function editOf(
  context: FixContext,
  eslint: ESLint,
  records: RecordOfSite[],
  file: string,
): Promise<FileEdit | undefined> {
  const text = await context.read(file);
  if (text === undefined) return undefined;
  records.length = 0;
  const messages = await lintSiteFile(eslint, context.cwd, file, text);
  const edits: TextEdit[] = [];
  for (const message of messages) {
    if (message.ruleId !== EMPTY_ASSERTION_RULE) continue;
    const plan = planFor(records, message);
    if (plan === undefined) continue;
    context.site(siteOf(file, message.line, plan));
    if (plan.kind === 'rewrite') edits.push(...plan.edits);
  }
  return edits.length === 0 ? undefined : { file, text: applyEdits(text, edits) };
}

export const emptyAssertionFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'empty-assertion',
  generate: async (context) => {
    const listed = await run(sourceFilesOf(context));
    if (listed.kind !== 'ok') return panic(causeOf(listed));
    const files = listed.value;
    if (files.length === 0) return [];
    const records: RecordOfSite[] = [];
    const eslint = siteLinter(context.cwd, {
      files: SOURCE_FILE_PATTERNS,
      plugins: {
        [TYPESCRIPT_PLUGIN]: typescriptPlugin,
        [RECORDER_PLUGIN]: { rules: { 'empty-assertions': recorderRule(records) } },
      },
      rules: {
        [EMPTY_ASSERTION_RULE]: ['error', { assertionStyle: 'never' }],
        [RECORDER_RULE]: 'error',
      },
      typed: false,
    });
    const edits: FileEdit[] = [];
    for (const file of files) {
      const edit = await editOf(context, eslint, records, file);
      if (edit !== undefined) edits.push(edit);
    }
    return edits;
  },
});
