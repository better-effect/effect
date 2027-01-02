import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { isRecord } from '@better-effect/kernel/guards';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { TEMPLATES } from '../../../cli/src/generate.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

type Style = Parameters<(typeof TEMPLATES)['airlocks/http.ts']['text']>[0];

const HTTP_ID = 'airlocks/http.ts';
const RESPONSE_ID = 'src/http-response.ts';
const POLICIES_ID = 'airlocks/policies.ts';
const POLICIES_PATH = 'src/policies.ts';
const LINT_STYLE: Style = Object.freeze({ importStyle: 'packages', extension: '.ts' });
const RENDERINGS: readonly Style[] = Object.freeze(
  (['packages', 'kit'] as const).flatMap((importStyle) =>
    (['.ts', '.js', ''] as const).map((extension) => ({ importStyle, extension })),
  ),
);
const HELPER = 'export function labelOf(status: number): string {\n  return String(status);\n}\n';
const TIMEOUT_MS = 120_000;
const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const OXLINT = path.join(REPOSITORY_ROOT, 'node_modules', '.bin', 'oxlint');

const created: string[] = [];

function renderedFiles(style: Style): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(TEMPLATES).flatMap(([id, template]) => {
      if (id === POLICIES_ID) return [[POLICIES_PATH, template.text(style)]];
      return id === HTTP_ID || id === RESPONSE_ID ? [[id, template.text(style)]] : [];
    }),
  );
}

function compilerOptions(extension: Style['extension']): Readonly<Record<string, unknown>> {
  const base = { composite: false, declaration: false, emitDeclarationOnly: false, noEmit: true };
  return extension === '' ? { ...base, module: 'esnext', moduleResolution: 'bundler' } : base;
}

function projectOf(files: Readonly<Record<string, string>>, extension: Style['extension']): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-http-recipe-')));
  created.push(dir);
  const all = {
    ...files,
    'package.json': JSON.stringify({
      name: 'http-recipe',
      type: 'module',
      engines: { node: '>=24.8.0' },
      dependencies: { '@better-effect/core': '*', '@better-effect/kit': '*' },
    }),
    'tsconfig.json': JSON.stringify({
      extends: path.join(REPOSITORY_ROOT, 'tsconfig.base.json'),
      compilerOptions: compilerOptions(extension),
      include: ['src', 'airlocks'],
    }),
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  mkdirSync(path.join(dir, 'node_modules', '@better-effect'), { recursive: true });
  for (const name of ['core', 'kit']) {
    symlinkSync(
      path.join(REPOSITORY_ROOT, 'packages', name),
      path.join(dir, 'node_modules', '@better-effect', name),
    );
  }
  return dir;
}

const recipeFiles = (files: Readonly<Record<string, string>>): readonly string[] =>
  Object.keys(files).filter((file) => file === HTTP_ID || file === RESPONSE_ID);

async function eslintErrors(): Promise<readonly string[]> {
  const files = renderedFiles(LINT_STYLE);
  const dir = projectOf(files, LINT_STYLE.extension);
  const eslint = new ESLint({
    cwd: dir,
    overrideConfigFile: path.join(REPOSITORY_ROOT, 'eslint.config.ts'),
    overrideConfig: { languageOptions: { parserOptions: { tsconfigRootDir: dir } } },
  });
  const results = await eslint.lintFiles([...recipeFiles(files)]);
  return results.flatMap(({ filePath, messages }) =>
    messages
      .filter(({ severity }) => severity === 2)
      .map(
        ({ line, ruleId, message }) =>
          `${path.relative(dir, filePath)}:${String(line)} ${ruleId ?? message}`,
      ),
  );
}

interface Finding {
  readonly file: string;
  readonly line: unknown;
  readonly code: string;
}

const fieldOf = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined;

function findingOf(diagnostic: unknown): readonly Finding[] {
  if (fieldOf(diagnostic, 'severity') !== 'error') return [];
  const labels = fieldOf(diagnostic, 'labels');
  const first: unknown = Array.isArray(labels) ? labels[0] : undefined;
  return [
    {
      file: String(fieldOf(diagnostic, 'filename')),
      line: fieldOf(fieldOf(first, 'span'), 'line'),
      code: String(fieldOf(diagnostic, 'code')),
    },
  ];
}

function oxlintErrors(files: Readonly<Record<string, string>>): readonly Finding[] {
  const dir = projectOf(files, LINT_STYLE.extension);
  const ran = spawnSync(
    OXLINT,
    ['-c', path.join(REPOSITORY_ROOT, '.oxlintrc.json'), '--format=json', ...recipeFiles(files)],
    { cwd: dir, encoding: 'utf8' },
  );
  const printed: unknown = JSON.parse(ran.stdout);
  const diagnostics = fieldOf(printed, 'diagnostics');
  expect(Array.isArray(diagnostics), ran.stderr).toBe(true);
  return Array.isArray(diagnostics) ? diagnostics.flatMap(findingOf) : [];
}

function compiled(style: Style) {
  const dir = projectOf(renderedFiles(style), style.extension);
  const ran = spawnSync(execPath, [TSC, '--pretty', 'false', '-p', 'tsconfig.json'], {
    cwd: dir,
    encoding: 'utf8',
  });
  return { ...style, code: ran.status, output: ran.stdout + ran.stderr };
}

afterAll(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the generated HTTP client recipe under the repository rules', () => {
  it(
    '[HRL-01] ESLint reports no error in the rendered recipe files',
    async () => {
      expect(await eslintErrors()).toStrictEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[HRL-02] oxlint reports no error in the rendered recipe files',
    () => {
      expect(oxlintErrors(renderedFiles(LINT_STYLE))).toStrictEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[HRL-03] [regression] each import style and extension compiles with the real packages',
    () => {
      expect(RENDERINGS.map(compiled)).toStrictEqual(
        RENDERINGS.map((style) => ({ ...style, code: 0, output: '' })),
      );
    },
    TIMEOUT_MS,
  );

  it(
    '[HRL-04] [regression] a helper added to the airlock file is still an error',
    () => {
      const files = renderedFiles(LINT_STYLE);
      const airlock = `${files[HTTP_ID] ?? ''}\n`;
      const line = airlock.split('\n').length;
      const errors = oxlintErrors({ ...files, [HTTP_ID]: airlock + HELPER });
      expect(
        errors
          .filter((error) => error.file === HTTP_ID && error.line === line)
          .map(({ code }) => code),
      ).toStrictEqual(['@better-effect(fallible-returns-result)']);
    },
    TIMEOUT_MS,
  );
});
