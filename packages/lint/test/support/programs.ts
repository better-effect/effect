import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';

export interface Source {
  readonly file: string;
  readonly code: string;
}

export type ProgramFor = (source: Source) => ts.Program | undefined;

const isRuleModule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

export function writeSource(root: string, source: Source): Source {
  const file = join(root, source.file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source.code);
  return { file, code: source.code };
}

export function programOfFiles(files: readonly string[]): ts.Program {
  return ts.createProgram([...files], { noEmit: true, noLib: true, types: [], noResolve: true });
}

export function lintSources(
  rule: YagniRule,
  cwd: string,
  sources: readonly Source[],
  options: readonly unknown[],
  programFor: ProgramFor,
): Linter.LintMessage[][] {
  const linter = new Linter({ cwd });
  const plugin = eslintCompatPlugin({ meta: { name: 'harness' }, rules: { subject: rule } });
  const eslintRule = plugin.rules['subject'];
  assert(isRuleModule(eslintRule), 'the rule has no create function');
  return sources.map((source) => {
    const program = programFor(source);
    return linter.verify(
      source.code,
      [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tseslint.parser,
            ...(program === undefined ? {} : { parserOptions: { programs: [program] } }),
          },
          plugins: { harness: { rules: { subject: eslintRule } } },
          rules: { 'harness/subject': ['error', ...options] },
        },
      ],
      { filename: source.file },
    );
  });
}
