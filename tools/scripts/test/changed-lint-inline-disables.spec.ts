import { fail } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isArray, isRecord, propertyOf } from '@better-effect/kernel/guards';
import local from '../../lint-local/local.plugin.ts';
import { changedBlocks, changedSet } from '../changed-lint-rules.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/lint.plugin.ts');
const CASE_TIMEOUT_MS = 120_000;
const TAG_RULE = '@better-effect/no-underscore-tag';
const COMMENT_RULE = '@better-effect/no-comments';
const UNUSED = 'unused directive';
const DISABLE = ['eslint', 'disable'].join('-');
const REASON = ' -- the case needs this shape';
const LINE_DISABLE = `// ${DISABLE}-next-line ${TAG_RULE}${REASON}`;
const BARE_DISABLE = `// ${DISABLE}-next-line ${TAG_RULE}`;
const OTHER_DISABLE = `// ${DISABLE}-next-line no-eval${REASON}`;
const FILE_DISABLE = `/* ${DISABLE} ${TAG_RULE}${REASON} */`;
const TRIGGER = "export const t = { _tag: 'X' };";
const SECOND_TRIGGER = "export const u = { _tag: 'Y' };";
const HELPER = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const QUOTED_DIRECTIVE = '// eslint-disable-next-line no-eval';
const STRING_FILE = 'tools/scripts/test/changed-lint-inline-disables.spec.ts';
const COMMENT_FILE = 'tools/lint-fixtures/clean/next-line-disable.ts';
const ROOT_OFF_RULES: readonly string[] = [
  'forward-signal',
  'name-your-ops',
  'no-effect-data-shape',
  'no-floating-op',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-promise-all-in-op',
  'no-shared-op-state',
  'no-underscore-tag',
];
const KINDS: readonly string[] = ['src/NAME.ts', 'test/NAME.spec.ts'];
const VARIANTS: Readonly<Record<string, readonly string[]>> = {
  plain: ['', TRIGGER, SECOND_TRIGGER],
  line: [LINE_DISABLE, TRIGGER, SECOND_TRIGGER],
  bare: [BARE_DISABLE, TRIGGER, SECOND_TRIGGER],
  idle: [LINE_DISABLE, 'export const v = 1;'],
  other: [OTHER_DISABLE, TRIGGER],
  whole: [FILE_DISABLE, TRIGGER, SECOND_TRIGGER],
};

const FOLDER = realpathSync(mkdtempSync(path.join(tmpdir(), 'inline-disables-')));

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    noEmit: true,
    target: 'es2023',
    module: 'esnext',
    moduleResolution: 'bundler',
  },
  include: ['packages/**/*.ts'],
});

const HOST: Linter.Config = {
  files: ['**/*.ts'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: FOLDER },
  },
};

interface Report {
  readonly line: number;
  readonly rule: string;
  readonly messageId: string | undefined;
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function fileOf(kind: string, name: string): string {
  return `packages/a/${kind.replace('NAME', name)}`;
}

async function linter(earlier: readonly Linter.Config[]): Promise<ESLint> {
  const lintEntry: unknown = await import(pathToFileURL(LINT_ENTRY).href);
  const ours = propertyOf(lintEntry, 'default', isPlugin);
  if (ours === undefined || !isPlugin(local)) return fail('the rule plugins did not load');
  const set = changedSet({ ours, local, blocks: await changedBlocks([]) });
  return new ESLint({
    cwd: FOLDER,
    overrideConfigFile: true,
    overrideConfig: [HOST, ...earlier, ...set],
  });
}

function reportOf({ line, ruleId, message, messageId }: Linter.LintMessage): Report {
  const rule = ruleId ?? (message.startsWith('Unused') ? UNUSED : message);
  return { line, rule, messageId };
}

async function reportsOn(
  file: string,
  earlier: readonly Linter.Config[] = [],
): Promise<readonly Report[]> {
  const eslint = await linter(earlier);
  const results = await eslint.lintFiles([file]);
  return results.flatMap((result) => result.messages.map(reportOf));
}

function linesOf(reports: readonly Report[], rule: string): readonly number[] {
  return reports.filter((report) => report.rule === rule).map((report) => report.line);
}

function findingsOf(file: string): unknown {
  const stdout = execFileSync(process.execPath, [HELPER, file], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

beforeAll(() => {
  writeTree(FOLDER, {
    'tsconfig.json': TSCONFIG,
    ...Object.fromEntries(
      KINDS.flatMap((kind) =>
        Object.entries(VARIANTS).map(([name, lines]) => [
          fileOf(kind, name),
          `${lines.join('\n')}\n`,
        ]),
      ),
    ),
  });
});

afterAll(() => {
  rmSync(FOLDER, { recursive: true, force: true });
});

describe('[changed-lint-inline-disables][DL-321] a disable works on one line with a reason', () => {
  it(
    '[CLD-1] a line disable with a reason silences its rule on that line and nothing else',
    async () => {
      for (const kind of KINDS) {
        const open = await reportsOn(fileOf(kind, 'plain'));
        expect(linesOf(open, TAG_RULE), kind).toStrictEqual([2, 3]);
        expect(await reportsOn(fileOf(kind, 'line')), kind).toStrictEqual(
          open.filter((report) => report.line !== 2 || report.rule !== TAG_RULE),
        );
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-2] a line disable without a reason is reported by no-comments',
    async () => {
      for (const kind of KINDS) {
        const reports = await reportsOn(fileOf(kind, 'bare'));
        expect(reports, kind).toContainEqual({
          line: 1,
          rule: COMMENT_RULE,
          messageId: 'directiveReason',
        });
        expect(linesOf(reports, TAG_RULE), kind).toStrictEqual([3]);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-3] a disable that silences nothing is reported as unused',
    async () => {
      for (const kind of KINDS) {
        expect(linesOf(await reportsOn(fileOf(kind, 'idle')), UNUSED), kind).toStrictEqual([1]);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-4] a disable for another rule leaves the finding',
    async () => {
      for (const kind of KINDS) {
        const reports = await reportsOn(fileOf(kind, 'other'));
        expect(linesOf(reports, TAG_RULE), kind).toStrictEqual([2]);
        expect(linesOf(reports, UNUSED), kind).toStrictEqual([1]);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-5] a file-level disable with a reason silences the rule in that file',
    async () => {
      for (const kind of KINDS) {
        const reports = await reportsOn(fileOf(kind, 'whole'));
        expect(linesOf(reports, TAG_RULE), kind).toStrictEqual([]);
        expect(linesOf(reports, UNUSED), kind).toStrictEqual([]);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-6] a test file with no disable is reported, and no rule is off for a test file',
    async () => {
      const file = 'packages/a/test/plain.spec.ts';
      expect(linesOf(await reportsOn(file), TAG_RULE)).toStrictEqual([2, 3]);
      const eslint = await linter([]);
      const config: unknown = await eslint.calculateConfigForFile(path.join(FOLDER, file));
      const rules = propertyOf(config, 'rules', isRecord) ?? {};
      const levels = ROOT_OFF_RULES.map((name) => {
        const entry: unknown = rules[`@better-effect/${name}`];
        const level: unknown = isArray(entry) ? entry[0] : entry;
        return [name, level];
      });
      expect(levels).toStrictEqual(ROOT_OFF_RULES.map((name) => [name, 2]));
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLD-7] a base entry that forbids inline config does not stop a disable from working',
    async () => {
      const forbidding: Linter.Config = { linterOptions: { noInlineConfig: true } };
      const reports = await reportsOn('packages/a/src/line.ts', [forbidding]);
      expect(linesOf(reports, TAG_RULE)).toStrictEqual([3]);
      expect(linesOf(reports, UNUSED)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );
});

describe('full-set-findings inline disable check', () => {
  it(
    '[FSF-01] a directive spelled only in a string literal is not reported',
    () => {
      expect(readFileSync(path.join(ROOT, STRING_FILE), 'utf8')).toContain(QUOTED_DIRECTIVE);
      expect(findingsOf(STRING_FILE)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[FSF-02] [regression] a real disable directive comment is reported',
    () => {
      expect(findingsOf(COMMENT_FILE)).toContain(`${COMMENT_FILE} inline disable`);
    },
    CASE_TIMEOUT_MS,
  );
});
