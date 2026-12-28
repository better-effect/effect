import path from 'node:path';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { expect } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import { noUnreachableRethrowRule } from '../../src/rules/no-unreachable-rethrow.ts';
import { coreProgram } from './core-program.ts';

interface Report {
  readonly messageId: string | undefined;
  readonly message: string;
  readonly at: string;
}

const RULE = 'no-unreachable-rethrow';
const PLUGIN = 'spec';
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-result');

export const STRICT_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-result-strict');

export const lines = (...rows: string[]): string => rows.join('\n');

export const IMPORT_CORE = "import { unreachable } from '@better-effect/core';";

export const DECLARATIONS = lines(
  "import type { Result } from '@better-effect/core';",
  'declare const r: Result<number, string>;',
  'declare const fail: (error: string) => number;',
);

export const moduleOf = (...body: string[]): string => lines(IMPORT_CORE, DECLARATIONS, ...body);

export const inRead = (...body: string[]): string =>
  lines('export const read = () => {', ...body, '};');

export const NOT_OK_GUARD = inRead(
  "if (r.kind !== 'ok') return unreachable(r.kind);",
  'return r.value;',
);

const isRule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' &&
  value !== null &&
  'create' in value &&
  typeof value.create === 'function';

const rulesOf = (): Readonly<Record<string, Rule.RuleModule>> => {
  const plugin = eslintCompatPlugin({
    meta: { name: PLUGIN },
    rules: { [RULE]: noUnreachableRethrowRule },
  });
  const rules: Record<string, Rule.RuleModule> = {};
  for (const [name, found] of Object.entries<unknown>(plugin.rules)) {
    if (isRule(found)) {
      rules[name] = found;
    }
  }
  return rules;
};

export const lint = (
  code: string,
  typed = true,
  dir = FIXTURE_DIR,
): readonly Linter.LintMessage[] => {
  const linter = new Linter({ configType: 'flat', cwd: dir });
  return linter.verify(
    code,
    [
      {
        files: ['**/*.ts'],
        plugins: { [PLUGIN]: { rules: rulesOf() } },
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: typed ? { projectService: true, tsconfigRootDir: dir } : {},
        },
        rules: { [`${PLUGIN}/${RULE}`]: 'error' },
      },
    ],
    { filename: path.join(dir, 'file.ts') },
  );
};

const textAt = (code: string, { line, column, endColumn }: Linter.LintMessage): string =>
  code.split('\n')[line - 1]?.slice(column - 1, (endColumn ?? column) - 1) ?? '';

export const reportsOf = (code: string, dir = FIXTURE_DIR): readonly Report[] =>
  lint(code, true, dir).map((found) => ({
    messageId: found.messageId,
    message: found.message,
    at: textAt(code, found),
  }));

const messageOf = (kinds: string, result: string): string =>
  `\`unreachable(...)\` runs here for a result of kind ${kinds}, so the real cause is replaced by an \`UnreachableError\`. Fix: call \`panic(causeOf(${result}))\` to throw the original value`;

export const reportOf = (at: string, kinds: string, result = 'r'): Report => ({
  messageId: 'unreachableRethrow',
  message: messageOf(kinds, result),
  at,
});

export const applied = (code: string, dir = FIXTURE_DIR): string => {
  const fix = lint(code, true, dir)[0]?.suggestions?.[0]?.fix;
  if (fix === undefined) return code;
  return `${code.slice(0, fix.range[0])}${fix.text}${code.slice(fix.range[1])}`;
};

const namesIn = (list: string): readonly string[] =>
  list
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');

export const coreImports = (code: string): readonly string[] =>
  [...code.matchAll(/import \{([^}]*)\} from '@better-effect\/core';/g)]
    .flatMap((found) => namesIn(found[1] ?? ''))
    .toSorted();

export const importsOf = (code: string): readonly string[] =>
  code
    .split('\n')
    .filter((line) => line.startsWith('import '))
    .map((line) =>
      line.replace(
        /\{([^}]*)\}/,
        (_, list: string) => `{ ${namesIn(list).toSorted().join(', ')} }`,
      ),
    );

const bodyOf = (code: string): readonly string[] =>
  code.split('\n').filter((line) => line !== '' && !line.startsWith('import '));

export const ALL_KINDS = 'failure, defect, aborted';
export const LOST_KINDS = 'defect, aborted';

export const compileErrorsOf = (code: string, dir = FIXTURE_DIR): readonly string[] => {
  const { program, file } = coreProgram(code, dir);
  return ts.getPreEmitDiagnostics(program, file).map((found) => `TS${String(found.code)}`);
};

const HELPERS = lines(
  'declare const other: Result<number, string>;',
  'declare const flag: boolean;',
  'declare const busy: () => boolean;',
  'declare const note: (value: unknown) => void;',
  'declare const outcome: { readonly result: Result<number, string> };',
  "type Lost = Exclude<Result<number, string>, { readonly kind: 'ok' }>;",
  'declare const lost: Lost;',
  'declare const isLost: (value: Result<number, string>) => value is Lost;',
);

export const sample = (...body: string[]): string => moduleOf(HELPERS, inRead(...body));

export const expectSilent = (code: string): void => {
  expect(compileErrorsOf(code)).toStrictEqual([]);
  expect(reportsOf(code)).toStrictEqual([]);
};

export const expectRepaired = (
  code: string,
  call: string,
  { kinds = ALL_KINDS, dir = FIXTURE_DIR, result = 'r', panic = 'panic', causeOf = 'causeOf' } = {},
): string => {
  expect(compileErrorsOf(code, dir)).toStrictEqual([]);
  expect(reportsOf(code, dir)).toStrictEqual([reportOf(call, kinds, result)]);
  const [found] = lint(code, true, dir);
  expect(found?.fix).toBeUndefined();
  expect(found?.suggestions?.map(({ messageId }) => messageId)).toStrictEqual(['panicWithCause']);
  const output = applied(code, dir);
  expect(output).not.toBe(code);
  expect(bodyOf(output)).toStrictEqual(
    bodyOf(code.replace(call, `${panic}(${causeOf}(${result}))`)),
  );
  expect(compileErrorsOf(output, dir)).toStrictEqual([]);
  expect(lint(output, true, dir)).toStrictEqual([]);
  return output;
};

export const expectNoSuggestion = (code: string, call: string, dir = FIXTURE_DIR): void => {
  expect(compileErrorsOf(code, dir)).toStrictEqual([]);
  expect(reportsOf(code, dir)).toStrictEqual([reportOf(call, ALL_KINDS)]);
  const [found] = lint(code, true, dir);
  expect(found?.fix).toBeUndefined();
  expect(found?.suggestions ?? []).toStrictEqual([]);
};
