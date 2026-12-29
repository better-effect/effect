import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { FILE_WIDE_MESSAGE } from '../../../../../tools/lint-local/no-file-wide-disable.ts';
import plugin from '../../../../../tools/lint-local/local.plugin.ts';

const RULE_NAME = 'no-file-wide-disable';
const RULE_ID = `local/${RULE_NAME}`;
const MESSAGE_ID = 'fileWide';
const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules', 'dist', 'out-tsc']);
const DIRECTIVE_LINE = /^\s*(?:\/\*|\/\/)\s*(?:eslint|oxlint|rslint)-disable(?:\s|\*\/|$)/;
const REASON = '-- fixture reason';

type Report = readonly [id: string, line: number, column: number];

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function lint(code: string): readonly Linter.LintMessage[] {
  const rule: unknown = Reflect.get(plugin.rules, RULE_NAME);
  expect(rule, `the plugin has the rule ${RULE_NAME}`).toBeDefined();
  const loaded: unknown = plugin;
  if (!isPlugin(loaded)) {
    return unreachable('the local plugin has no rules');
  }
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { local: loaded },
    rules: { [RULE_ID]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename: 'sample.ts' });
}

function reportsOf(code: string): readonly Report[] {
  return lint(code).map((message): Report => {
    const id = message.ruleId === RULE_ID ? message.messageId : undefined;
    return [id ?? message.message, message.line, message.column];
  });
}

function reportAt(line: number, column = 1): Report {
  return [MESSAGE_ID, line, column];
}

function sourceFilesUnder(folder: string): readonly string[] {
  return readdirSync(path.join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.ts'))
    .filter((entry) => !entry.split(path.sep).some((part) => SKIPPED_FOLDERS.has(part)))
    .map((entry) => path.join(folder, entry));
}

function packageSourceFolders(): readonly string[] {
  return readdirSync(path.join(ROOT, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join('packages', entry.name, 'src'))
    .filter((folder) => readdirSync(path.join(ROOT, path.dirname(folder))).includes('src'));
}

function directiveFiles(): readonly string[] {
  return [...packageSourceFolders(), 'tools/scripts']
    .flatMap(sourceFilesUnder)
    .filter((file) =>
      readFileSync(path.join(ROOT, file), 'utf8')
        .split('\n')
        .some((line) => DIRECTIVE_LINE.test(line)),
    )
    .map((file) => file.split(path.sep).join('/'));
}

describe('no-file-wide-disable', () => {
  it('[FW-01] [regression] a block disable that names a rule is reported once at the comment', () => {
    const code = `/* eslint-disable no-console */\nexport const noop = (): void => undefined;\n`;
    expect(reportsOf(code)).toEqual([reportAt(1)]);
  });

  it('[FW-02] [regression] the oxlint and rslint spellings are reported', () => {
    expect(reportsOf('/* oxlint-disable no-console */\nexport const a = 1;\n')).toEqual([
      reportAt(1),
    ]);
    expect(reportsOf('/* rslint-disable no-console */\nexport const a = 1;\n')).toEqual([
      reportAt(1),
    ]);
  });

  it('[FW-03] [regression] next-line, same-line and enable directives are not reported', () => {
    const sources = [
      `// eslint-disable-next-line no-console ${REASON}\nexport const a = 1;\n`,
      `/* eslint-disable-next-line no-console */\nexport const a = 1;\n`,
      `export const a = 1; // eslint-disable-line no-console\n`,
      `export const a = 1; /* oxlint-disable-line no-console */\n`,
      `// rslint-disable-next-line no-console\nexport const a = 1;\n`,
      `/* eslint-enable no-console */\nexport const a = 1;\n`,
    ];
    expect(sources.map(reportsOf)).toEqual(sources.map(() => []));
  });

  it('[FW-04] [regression] a comment or string that only mentions the directive is not reported', () => {
    const sources = [
      `// never write eslint-disable at the top of a file\nexport const a = 1;\n`,
      `/* see the eslint-disable documentation */\nexport const a = 1;\n`,
      `export const text = '/* eslint-disable no-console */';\n`,
      `/* eslint-disabled no-console */\nexport const a = 1;\n`,
      `// the eslint-disable-next-line form is allowed\nexport const a = 1;\n`,
    ];
    expect(sources.map(reportsOf)).toEqual(sources.map(() => []));
  });

  it('[FW-05] [regression] a reason after the double dash does not excuse the directive', () => {
    const code = `/* eslint-disable no-console ${REASON} */\nexport const a = 1;\n`;
    expect(reportsOf(code)).toEqual([reportAt(1)]);
  });

  it('[FW-06] [regression] two directives give two reports', () => {
    const code = [
      '/* eslint-disable no-console */',
      'export const a = 1;',
      '  /* oxlint-disable no-eval */',
      'export const b = 2;',
      '',
    ].join('\n');
    expect(reportsOf(code)).toEqual([reportAt(1), reportAt(3, 3)]);
  });

  it('[FW-07] [regression] an empty file and a file without comments give no report', () => {
    expect(reportsOf('')).toEqual([]);
    expect(reportsOf('export const a = 1;\n')).toEqual([]);
  });

  it('[FW-08] [regression] the line-comment form is reported', () => {
    const code = `// eslint-disable no-console\nexport const a = 1;\n`;
    expect(reportsOf(code)).toEqual([reportAt(1)]);
  });

  it('[FW-09] [regression] a directive after code is reported', () => {
    const code = `export const a = 1;\n/* eslint-disable no-console */\nexport const b = 2;\n`;
    expect(reportsOf(code)).toEqual([reportAt(2)]);
  });

  it('[FW-10] [regression] the message names the next-line way out and no config override', () => {
    const [message] = lint('/* eslint-disable no-console */\nexport const a = 1;\n');
    expect(message?.ruleId).toBe(RULE_ID);
    expect(message?.message).toBe(FILE_WIDE_MESSAGE);
  });

  it('[FW-11] [regression] no source file under packages/*/src or tools/scripts holds a file-wide directive', () => {
    expect(directiveFiles()).toEqual([]);
  });
});
