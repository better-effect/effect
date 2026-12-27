import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import type { Linter, Scope, SourceCode } from 'eslint';
import { parser } from 'typescript-eslint';
import { listSourceFiles } from '../project.ts';
import type { CheckFinding } from '../types.ts';
import type { FileEdit, FixContext, FixSite } from './fix.ts';
import { isInScope } from './fix-agent-scope.ts';

export const REQUIRE_AWAIT_RULE = '@typescript-eslint/require-await';

export const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

export const TYPE_ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';

export const TEST_FILE_PATTERNS: readonly string[] = Object.freeze([
  '**/{test,tests,__tests__}/**/*.{ts,tsx,mts,cts}',
  '**/*.{spec,test}.{ts,tsx,mts,cts}',
]);

export const SOURCE_FILE_PATTERNS: readonly string[] = Object.freeze(['**/*.{ts,tsx,mts,cts}']);

export const MECHANICAL_LABEL = 'mechanical (allow-list)';

export const LEFT_LABEL = 'left for the agent';

export const LEFT_NOT_A_SINGLE_RETURN =
  'the body does more than return one value: keep `async` and put the work behind an `await`';

export const LEFT_NOT_ALLOW_LISTED =
  'the returned value is not on the allow-list: use `async () => Promise.resolve(<value>)` only when evaluating the value cannot throw';

export const LEFT_NOT_AN_ARROW =
  'only arrow functions are rewritten: change the function or method the same way by hand';

export const LEFT_CLASSIFY_OPTIONS =
  'the call passes options besides `classify`: keep the inline `airlock`, or pick the helper by hand';

export const LEFT_CLASSIFY_SHAPE =
  'the argument is not an object literal with one `classify` property';

export const LEFT_HELPER_UNREACHABLE =
  '`classifyingAirlock` is not reachable from this package: add `{ "path": "../kernel/tsconfig.spec.json" }` to `references` of `tsconfig.spec.json`';

export const LEFT_EMPTY_MUTABLE =
  'the array type is mutable, so one shared constant is unsafe: declare const <name>: <type> = [] where the value is used, and use the name';

export const LEFT_EMPTY_POSITION =
  'the assertion is not a variable initializer or an object property: declare const <name>: <type> = [] before the statement, and use the name';

export const LEFT_EMPTY_UNSAFE_HOIST =
  'a named constant before the statement is not safe here (function boundary, name in use, no block, case clause, super call, shared line or comment): declare it by hand';

export const LEFT_EMPTY_NOT_ARRAY_TYPE =
  'the type is not an array type: use a typed constant, or change the type by hand';

export const LEFT_JSON_ASSERTION =
  'declare const <name>: unknown = JSON.parse(<text>), and check its shape with a type guard before use';

export const LEFT_ASSERTION_ANY =
  'the value is `any`, so the assertion is the only type it has: narrow it with a type guard, then remove the assertion';

export const LEFT_ASSERTION_NOT_A_NAME =
  'only a plain name or property read is rewritten: remove the assertion by hand, then run the type check';

export const LEFT_ASSERTION_COMMENT =
  'a comment sits inside the assertion: move the comment, then remove the assertion by hand';

export const LEFT_ASSERTION_UNPROVEN =
  'the declared return type is `any`, or this file or a file that it imports has a type error: fix that first, then run the fix again';

export const LEFT_PROMISE_HIDDEN =
  'the file has its own `Promise` here: rename it, or change the arrow function by hand';

export const LEFT_HELPER_HIDDEN =
  '`classifyingAirlock` is another local name here: rename it, or change the call by hand';

const BYTE_ORDER_MARK = '\uFEFF';

const JOINING_TOKEN = Object.freeze(/^[([`]/u);

const TOKEN_AFTER_ARROW = Object.freeze(/^[([`/+-]/u);

const TEST_DIRECTORIES: readonly string[] = Object.freeze(['test', 'tests', '__tests__']);

const TEST_SOURCE_FILE = Object.freeze(/\.(?:ts|tsx|mts|cts)$/u);

const TEST_NAMED_FILE = Object.freeze(/\.(?:spec|test)\.(?:ts|tsx|mts|cts)$/u);

export const SITE_IGNORES: readonly string[] = Object.freeze([
  '**/node_modules/**',
  '**/dist/**',
  '**/out-tsc/**',
  '**/coverage/**',
]);

export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface FixPlanRecord<Plan> {
  readonly line: number;
  readonly column: number;
  readonly plan: Plan;
}

export interface LeftPlan {
  readonly kind: 'left';
  readonly suggestion: string;
}

export interface SitePosition {
  readonly line: number;
  readonly column: number;
}

export interface SiteEditing<Plan> {
  readonly eslint: ESLint;
  readonly records: FixPlanRecord<Plan>[];
  readonly rule: string;
  readonly planFor: (
    records: readonly FixPlanRecord<Plan>[],
    message: SitePosition,
  ) => Plan | undefined;
  readonly siteOf: (file: string, line: number, plan: Plan) => FixSite;
  readonly editsOf: (plan: Plan) => readonly TextEdit[];
}

type SiteOfPlan = (
  file: string,
  line: number,
  plan: { readonly kind: 'rewrite' } | LeftPlan,
) => FixSite;

export interface SiteLinter {
  readonly plugins: NonNullable<Linter.Config['plugins']>;
  readonly rules: Linter.RulesRecord;
  readonly typed: boolean;
  readonly files?: readonly string[];
}

export function resolveVariable(scope: Scope.Scope, name: string): Scope.Variable | undefined {
  for (let current: Scope.Scope | null = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
  }
  return undefined;
}

function outcomeText(site: FixSite): string {
  if (site.outcome === 'mechanical') return MECHANICAL_LABEL;
  return site.suggestion === undefined ? LEFT_LABEL : `${LEFT_LABEL}: ${site.suggestion}`;
}

export function siteLine(site: FixSite): string {
  return `check --fix: ${site.file}:${String(site.line)} ${site.rule}: ${outcomeText(site)}`;
}

export function siteFinding(site: FixSite): CheckFinding {
  return { rule: site.rule, file: site.file, line: site.line, message: outcomeText(site) };
}

export function isTestFile(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';
  if (!TEST_SOURCE_FILE.test(name)) return false;
  if (TEST_NAMED_FILE.test(name)) return true;
  return segments.slice(0, -1).some((segment) => TEST_DIRECTORIES.includes(segment));
}

export const testFilesOf = (context: FixContext): Op<readonly string[]> =>
  op('testFilesOf')(async (ctx): Promise<readonly string[]> => {
    const files = await ctx.use(listSourceFiles(context.cwd, context.ports));
    return files.filter((file) => isTestFile(file) && isInScope(file, context.scope));
  });

export const sourceFilesOf = (context: FixContext): Op<readonly string[]> =>
  op('sourceFilesOf')(async (ctx): Promise<readonly string[]> => {
    const files = await ctx.use(listSourceFiles(context.cwd, context.ports));
    return files.filter((file) => isInScope(file, context.scope));
  });

export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  const ordered = [...edits].toSorted((a, b) =>
    a.start === b.start ? b.end - a.end : b.start - a.start,
  );
  let current = text;
  for (const edit of ordered) {
    current = `${current.slice(0, edit.start)}${edit.text}${current.slice(edit.end)}`;
  }
  return current;
}

export function siteLinter(cwd: string, setup: SiteLinter): ESLint {
  const parserOptions = setup.typed ? { projectService: true, tsconfigRootDir: cwd } : {};
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    errorOnUnmatchedPattern: false,
    overrideConfig: [
      { ignores: [...SITE_IGNORES] },
      { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' } },
      {
        files: [...(setup.files ?? TEST_FILE_PATTERNS)],
        plugins: setup.plugins,
        rules: setup.rules,
        languageOptions: { parser, parserOptions },
      },
    ],
  });
}

export async function lintSiteFile(
  eslint: ESLint,
  cwd: string,
  file: string,
  text: string,
): Promise<readonly Linter.LintMessage[]> {
  const [result] = await eslint.lintText(text, { filePath: join(cwd, file) });
  return result === undefined || result.messages.some((message) => message.fatal === true)
    ? []
    : result.messages;
}

export function leftPlan(suggestion: string): LeftPlan {
  return { kind: 'left', suggestion };
}

export function planAt<Plan>(
  records: readonly FixPlanRecord<Plan>[],
  message: SitePosition,
): Plan | undefined {
  return records.find((record) => record.line === message.line && record.column === message.column)
    ?.plan;
}

export function siteOfRule(rule: string): SiteOfPlan {
  return (file, line, plan) => {
    const base = { file, line, rule };
    return plan.kind === 'rewrite'
      ? { ...base, outcome: 'mechanical' }
      : { ...base, outcome: 'left', suggestion: plan.suggestion };
  };
}

export async function readMarked(
  context: FixContext,
  file: string,
): Promise<{ readonly mark: string; readonly text: string } | undefined> {
  const source = await context.read(file);
  if (source === undefined) return undefined;
  const mark = source.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  return { mark, text: source.slice(mark.length) };
}

async function editFileOf<Plan>(
  context: FixContext,
  editing: SiteEditing<Plan>,
  file: string,
): Promise<FileEdit | undefined> {
  const read = await readMarked(context, file);
  if (read === undefined) return undefined;
  const { mark, text } = read;
  editing.records.length = 0;
  const messages = await lintSiteFile(editing.eslint, context.cwd, file, text);
  const edits: TextEdit[] = [];
  for (const message of messages) {
    if (message.ruleId !== editing.rule) continue;
    const plan = editing.planFor(editing.records, message);
    if (plan === undefined) continue;
    context.site(editing.siteOf(file, message.line, plan));
    edits.push(...editing.editsOf(plan));
  }
  return edits.length === 0 ? undefined : { file, text: `${mark}${applyEdits(text, edits)}` };
}

export async function editFilesOf<Plan>(
  context: FixContext,
  files: readonly string[],
  editing: SiteEditing<Plan>,
): Promise<readonly FileEdit[]> {
  const edits: FileEdit[] = [];
  for (const file of files) {
    const edit = await editFileOf(context, editing, file);
    if (edit !== undefined) edits.push(edit);
  }
  return edits;
}

export function terminatorAt(sourceCode: SourceCode, end: number, afterArrow = false): string {
  const next = sourceCode.ast.tokens.find((token) => token.range[0] >= end);
  const joining = afterArrow ? TOKEN_AFTER_ARROW : JOINING_TOKEN;
  return next !== undefined && joining.test(next.value) ? ';' : '';
}

export function hasCommentIn(sourceCode: SourceCode, start: number, end: number): boolean {
  return sourceCode.getAllComments().some((comment) => {
    const [from, to] = comment.range ?? [-1, -1];
    return from >= start && to <= end;
  });
}
