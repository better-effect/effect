import { causeOf, panic, run } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { relative, sep } from 'node:path';
import type { Rule, SourceCode } from 'eslint';
import {
  TypeFlags,
  findAncestor,
  forEachChild,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isConditionalExpression,
  isExportDeclaration,
  isFunctionLike,
  isIdentifier,
  isImportDeclaration,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSourceFile,
  isTypeReferenceNode,
} from 'typescript';
import type {
  AsExpression,
  Expression,
  Node,
  Program,
  SourceFile,
  Type,
  TypeChecker,
  TypeNode,
} from 'typescript';
import type { FixGenerator } from './fix.ts';
import { jsonAssertionEnds } from './fix-json-assertion.ts';
import {
  LEFT_ASSERTION_ANY,
  LEFT_ASSERTION_COMMENT,
  LEFT_ASSERTION_NOT_A_NAME,
  LEFT_ASSERTION_UNPROVEN,
  SOURCE_FILE_PATTERNS,
  TYPE_ASSERTION_RULE,
  editFilesOf,
  hasCommentIn,
  isTestFile,
  leftPlan,
  planAt,
  siteLinter,
  siteOfRule,
  sourceFilesOf,
} from './fix-sites.ts';
import type { FixPlanRecord, LeftPlan, TextEdit } from './fix-sites.ts';

type Plan = { readonly kind: 'rewrite'; readonly edit: TextEdit } | LeftPlan;

type RecordOfSite = FixPlanRecord<Plan>;

interface AssertionSite {
  readonly node: AsExpression;
  readonly value: Type;
  readonly declared: Type;
}

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/type-assertions`;

const AS_WORD = Object.freeze(/\bas\b/u);

const WORD_CHARACTER = Object.freeze(/[$\p{ID_Continue}]/u);

const JOINING_TOKEN = Object.freeze(/^[([`]/u);

function isProgram(value: unknown): value is Program {
  return (
    isRecord(value) &&
    typeof value['getTypeChecker'] === 'function' &&
    typeof value['getSourceFile'] === 'function'
  );
}

function programIn(parserServices: unknown): Program | undefined {
  if (!isRecord(parserServices)) return undefined;
  const program = parserServices['program'];
  return isProgram(program) ? program : undefined;
}

function assertionsIn(node: Node): readonly AsExpression[] {
  const nested: AsExpression[] = [];
  forEachChild(node, (child) => {
    nested.push(...assertionsIn(child));
  });
  return isAsExpression(node) ? [node, ...nested] : nested;
}

function isConstType(type: TypeNode): boolean {
  return isTypeReferenceNode(type) && isIdentifier(type.typeName) && type.typeName.text === 'const';
}

function unwrapped(node: Expression): Expression {
  let current = node;
  while (isParenthesizedExpression(current)) current = current.expression;
  return current;
}

function isEmptyArray(node: Expression): boolean {
  const inner = unwrapped(node);
  return isArrayLiteralExpression(inner) && inner.elements.length === 0;
}

function isNameRead(node: Expression): boolean {
  const inner = unwrapped(node);
  if (isIdentifier(inner)) return true;
  return (
    isPropertyAccessExpression(inner) &&
    inner.questionDotToken === undefined &&
    isNameRead(inner.expression)
  );
}

function passesValue(parent: Node, child: Node): boolean {
  if (isParenthesizedExpression(parent)) return true;
  return isConditionalExpression(parent) && parent.condition !== child;
}

function isReturnedWithType(node: AsExpression): boolean {
  let current: Node = node;
  while (passesValue(current.parent, current)) current = current.parent;
  const { parent } = current;
  if (isArrowFunction(parent) && parent.body === current) return parent.type !== undefined;
  if (!isReturnStatement(parent)) return false;
  return findAncestor(parent, isFunctionLike)?.type !== undefined;
}

function siteAt(checker: TypeChecker, node: AsExpression): AssertionSite | undefined {
  if (isConstType(node.type) || isEmptyArray(node.expression)) return undefined;
  if (!isReturnedWithType(node)) return undefined;
  const declared = checker.getContextualType(node);
  if (declared === undefined) return undefined;
  const value = checker.getTypeAtLocation(node.expression);
  return checker.isTypeAssignableTo(value, declared) ? { node, value, declared } : undefined;
}

function isAny(type: Type): boolean {
  return (type.flags & TypeFlags.Any) !== 0;
}

function importedFiles(program: Program, file: SourceFile): readonly SourceFile[] {
  const checker = program.getTypeChecker();
  return file.statements.flatMap((statement) => {
    if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) return [];
    if (statement.moduleSpecifier === undefined) return [];
    const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
    return (symbol?.declarations ?? []).filter((declaration) => isSourceFile(declaration));
  });
}

function hasTypeError(program: Program, start: SourceFile): boolean {
  const seen = new Set<SourceFile>([start]);
  for (const file of seen) {
    if (program.getSemanticDiagnostics(file).length > 0) return true;
    for (const next of importedFiles(program, file)) {
      if (!next.isDeclarationFile) seen.add(next);
    }
  }
  return false;
}

function onceOf(read: () => boolean): () => boolean {
  let known: boolean | undefined;
  return () => {
    known ??= read();
    return known;
  };
}

function terminatorAt(sourceCode: SourceCode, end: number): string {
  const next = sourceCode.ast.tokens.find((token) => token.range[0] >= end);
  return next !== undefined && JOINING_TOKEN.test(next.value) ? ';' : '';
}

function editOf(node: AsExpression, sourceCode: SourceCode): TextEdit {
  const replaced = isParenthesizedExpression(node.parent) ? node.parent : node;
  const start = replaced.getStart();
  const before = replaced.getSourceFile().text.charAt(start - 1);
  const space = WORD_CHARACTER.test(before) ? ' ' : '';
  const terminator = terminatorAt(sourceCode, replaced.end);
  return { start, end: replaced.end, text: `${space}${node.expression.getText()}${terminator}` };
}

function planOf(site: AssertionSite, sourceCode: SourceCode, hasErrors: () => boolean): Plan {
  const { node, value, declared } = site;
  if (isAny(value)) return leftPlan(LEFT_ASSERTION_ANY);
  if (!isNameRead(node.expression)) return leftPlan(LEFT_ASSERTION_NOT_A_NAME);
  const edit = editOf(node, sourceCode);
  if (hasCommentIn(sourceCode, edit.start, edit.end)) return leftPlan(LEFT_ASSERTION_COMMENT);
  if (isAny(declared) || hasErrors()) return leftPlan(LEFT_ASSERTION_UNPROVEN);
  return { kind: 'rewrite', edit };
}

function recordFile(
  context: Rule.RuleContext,
  records: RecordOfSite[],
  owned: ReadonlySet<number>,
): void {
  const parserServices: unknown = context.sourceCode.parserServices;
  const program = programIn(parserServices);
  const file = program?.getSourceFile(context.filename);
  if (program === undefined || file === undefined) return;
  const checker = program.getTypeChecker();
  const hasErrors = onceOf(() => hasTypeError(program, file));
  for (const node of assertionsIn(file)) {
    if (owned.has(node.end)) continue;
    const site = siteAt(checker, node);
    if (site === undefined) continue;
    const loc = context.sourceCode.getLocFromIndex(node.getStart());
    records.push({
      line: loc.line,
      column: loc.column + 1,
      plan: planOf(site, context.sourceCode, hasErrors),
    });
    context.report({ loc, message: TYPE_ASSERTION_RULE });
  }
}

function recorderRule(records: RecordOfSite[]): Rule.RuleModule {
  return {
    meta: { schema: [] },
    create: (context) => {
      const owned = new Set<number>();
      const isTest = isTestFile(relative(context.cwd, context.filename).split(sep).join('/'));
      return {
        CallExpression: (node) => {
          if (!isTest) return;
          for (const end of jsonAssertionEnds(node, context.sourceCode)) owned.add(end);
        },
        'Program:exit': () => {
          recordFile(context, records, owned);
        },
      };
    },
  };
}

export const typeAssertionFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'type-assertion',
  generate: async (context) => {
    const listed = await run(sourceFilesOf(context));
    if (listed.kind !== 'ok') return panic(causeOf(listed));
    const files: string[] = [];
    for (const file of listed.value) {
      const text = await context.read(file);
      if (text !== undefined && AS_WORD.test(text)) files.push(file);
    }
    if (files.length === 0) return [];
    const records: RecordOfSite[] = [];
    const eslint = siteLinter(context.cwd, {
      files: SOURCE_FILE_PATTERNS,
      plugins: {
        [RECORDER_PLUGIN]: { rules: { 'type-assertions': recorderRule(records) } },
      },
      rules: { [RECORDER_RULE]: 'error' },
      typed: true,
    });
    return editFilesOf(context, files, {
      eslint,
      records,
      rule: RECORDER_RULE,
      planFor: planAt,
      siteOf: siteOfRule(TYPE_ASSERTION_RULE),
      editsOf: (plan) => (plan.kind === 'rewrite' ? [plan.edit] : []),
    });
  },
});
