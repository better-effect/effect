import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { lintTargets } from './support/lint-targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const NATIVE_LOADER = 'unstable_native_nodejs_ts_config';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const ESLINT_URL = pathToFileURL(createRequire(import.meta.url).resolve('eslint')).href;
const RUN_TIMEOUT_MS = 30_000;
const SOURCE = "export const level = (): string => 'error';\n";
const FAILURE = 'the source of dep does not load';
const BROKEN_SOURCE = `${SOURCE}throw new Error('${FAILURE}');\n`;
const OLDER_BUILD = 'export const legacy = true;\n';
const CONFIG = [
  "import { level } from 'dep';",
  '',
  "export default [{ files: ['**/*.js'], rules: { 'no-debugger': level() } }];",
  '',
].join('\n');

const LINT_SCRIPT = [
  `const { default: api } = await import(${JSON.stringify(ESLINT_URL)});`,
  "const results = await new api.ESLint({ cwd: process.cwd() }).lintFiles(['use.js']);",
  'const rules = results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId));',
  'console.log(JSON.stringify(rules));',
].join('\n');

let root = '';

function write(file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function environmentOf(name: string): Readonly<Record<string, string>> {
  const project: unknown = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8'),
  );
  const targets = isRecord(project) ? project['targets'] : undefined;
  const target = isRecord(targets) ? targets[name] : undefined;
  const options = isRecord(target) ? target['options'] : undefined;
  const env = isRecord(options) ? options['env'] : undefined;
  if (!isRecord(env)) return {};
  return Object.fromEntries(
    Object.entries(env).flatMap(([key, value]) => (isString(value) ? [[key, value] as const] : [])),
  );
}

function runNode(script: string, env: Readonly<Record<string, string>>) {
  const inherited = Object.entries(process.env).filter(
    ([key]) => key !== 'NODE_OPTIONS' && key !== 'ESLINT_FLAGS',
  );
  const run = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: root,
    env: { ...Object.fromEntries(inherited), ...env },
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: run.status, stdout: run.stdout.trim(), stderr: run.stderr };
}

function lintWith(env: Readonly<Record<string, string>>) {
  return runNode(LINT_SCRIPT, env);
}

function loadWith(env: Readonly<Record<string, string>>) {
  const config = JSON.stringify(pathToFileURL(path.join(root, 'eslint.config.ts')).href);
  return runNode(
    `const { default: blocks } = await import(${config});\nconsole.log(blocks[0].rules['no-debugger']);`,
    env,
  );
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'lint-config-sources-')));
  write('package.json', JSON.stringify({ type: 'module' }));
  write(
    'dep/package.json',
    JSON.stringify({
      name: 'dep',
      type: 'module',
      exports: {
        '.': { '@better-effect/source': './src/index.ts', default: './dist/index.js' },
      },
    }),
  );
  write('dep/src/index.ts', SOURCE);
  write('eslint.config.ts', CONFIG);
  write('use.js', 'debugger;\n');
  mkdirSync(path.join(root, 'node_modules'));
  symlinkSync('../dep', path.join(root, 'node_modules/dep'), 'dir');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the gates load the ESLint config from the sources of our packages', () => {
  it('[LCS-01] the lint target of every project has ESLint load its config with the condition of the sources', () => {
    const targets = lintTargets(REPO_ROOT);
    expect(targets.length).toBeGreaterThan(50);
    const without = targets.filter(
      ({ env }) =>
        env['ESLINT_FLAGS'] !== NATIVE_LOADER || env['NODE_OPTIONS'] !== SOURCE_CONDITION,
    );
    expect(without.map(({ name }) => name)).toStrictEqual([]);
  });

  it('[LCS-02] lint-rule-rows gives ESLint and oxlint the condition of the sources', () => {
    expect(environmentOf('lint-rule-rows')).toStrictEqual({
      ESLINT_FLAGS: NATIVE_LOADER,
      NODE_OPTIONS: SOURCE_CONDITION,
    });
  });

  it('[LCS-03] [regression] changed-lint has the condition of the sources', () => {
    expect(environmentOf('changed-lint')).toMatchObject({ NODE_OPTIONS: SOURCE_CONDITION });
  });

  it('[LCS-04] lint-rule-rows lints with no build of a package that the config loads', () => {
    expect(lintWith(environmentOf('lint-rule-rows'))).toMatchObject({
      status: 0,
      stdout: '["no-debugger"]',
    });
  });

  it('[LCS-05] lint-rule-rows reads the source when the build is older', () => {
    write('dep/dist/index.js', OLDER_BUILD);
    expect(lintWith(environmentOf('lint-rule-rows'))).toMatchObject({
      status: 0,
      stdout: '["no-debugger"]',
    });
  });

  it('[LCS-06] lint-rule-rows stops with the error of a source that does not load', () => {
    write('dep/src/index.ts', BROKEN_SOURCE);
    const run = lintWith(environmentOf('lint-rule-rows'));
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(FAILURE);
  });

  it('[LCS-07] [regression] an older build stops ESLint when it loads its config without the native loader', () => {
    write('dep/dist/index.js', OLDER_BUILD);
    const run = lintWith({ NODE_OPTIONS: SOURCE_CONDITION });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('is not a function');
  });

  it('[LCS-08] [regression] changed-lint loads the config with no build and with an older build', () => {
    const env = environmentOf('changed-lint');
    expect(loadWith(env)).toMatchObject({ status: 0, stdout: 'error' });
    write('dep/dist/index.js', OLDER_BUILD);
    expect(loadWith(env)).toMatchObject({ status: 0, stdout: 'error' });
  });

  it('[LCS-09] [regression] changed-lint stops with the error of a source that does not load', () => {
    write('dep/src/index.ts', BROKEN_SOURCE);
    const run = loadWith(environmentOf('changed-lint'));
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(FAILURE);
  });
});
