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

export const EMPTY_ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';

export const SUGGEST_EXTRACT_RULE = '@better-effect/suggest-extract';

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

export const LEFT_CAST_NOT_NEEDED = 'removing the cast gives no type error: delete `as never`';

export const LEFT_CAST_SAME_LINE =
  'two casts share the line, so one directive cannot prove both: put each argument on its own line';

export const LEFT_CAST_SHAPE =
  'the argument holds a second cast, or a comment inside the cast: remove them and run the command again';

export const LEFT_CAST_EXPORTED =
  'the call is inside an exported statement, so its type can change in other files: check those files and rewrite it by hand';

export const LEFT_CAST_OTHER_ERROR =
  'the rewrite changes other type errors of the file: fix the types by hand';

export const LEFT_CAST_NO_PROJECT =
  'no `tsconfig` includes the file, so no type check can prove the rewrite: add the file to a `tsconfig`';

export const LEFT_CAST_NOT_ARGUMENT =
  'the type error is not only about this argument, so a directive would hide another error: fix the types by hand';

export const LEFT_SCHEMA_SHAPE =
  'the call is not inside an unexported top-level `const` with one plain name and no type annotation, the import is not a named import, or a comment touches the declaration: give the schema a name in `test/airlocks/`';

export const LEFT_SCHEMA_OUTER_NAME =
  'the declaration uses a name of the test file that does not move with it: move both to `test/airlocks/` by hand';

export const LEFT_SCHEMA_NO_TEST_FOLDER =
  'the file is in no `test`, `tests` or `__tests__` folder: move the file into one, or move the schema by hand';

export const LEFT_SCHEMA_TARGET_EXISTS =
  'the target module exists, or another file of this run takes it: add the schema there';

export const LEFT_SCHEMA_TARGET_NOT_SELECTED =
  'the target module is outside the file arguments: name the test folder instead';

export const LEFT_SCHEMA_NOT_PLAIN =
  'the value can change in another module (`import.meta`, a function, a global, or a library call outside a `const`): move it by hand';

export const LEFT_SCHEMA_TYPE_CHECK =
  'the test file or the new module would get a type error, for example because the `files` list of the `tsconfig` does not name the module: move it by hand';

const BYTE_ORDER_MARK = '\uFEFF';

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

export async function editFileOf<Plan>(
  context: FixContext,
  eslint: ESLint,
  records: FixPlanRecord<Plan>[],
  file: string,
  rule: string,
  planFor: (
    records: readonly FixPlanRecord<Plan>[],
    message: { readonly line: number; readonly column: number },
  ) => Plan | undefined,
  siteOf: (file: string, line: number, plan: Plan) => FixSite,
  editsOf: (plan: Plan) => readonly TextEdit[],
): Promise<FileEdit | undefined> {
  const source = await context.read(file);
  if (source === undefined) return undefined;
  const mark = source.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const text = source.slice(mark.length);
  records.length = 0;
  const messages = await lintSiteFile(eslint, context.cwd, file, text);
  const edits: TextEdit[] = [];
  for (const message of messages) {
    if (message.ruleId !== rule) continue;
    const plan = planFor(records, message);
    if (plan === undefined) continue;
    context.site(siteOf(file, message.line, plan));
    edits.push(...editsOf(plan));
  }
  return edits.length === 0 ? undefined : { file, text: `${mark}${applyEdits(text, edits)}` };
}

export function hasCommentIn(sourceCode: SourceCode, start: number, end: number): boolean {
  return sourceCode.getAllComments().some((comment) => {
    const [from, to] = comment.range ?? [-1, -1];
    return from >= start && to <= end;
  });
}
