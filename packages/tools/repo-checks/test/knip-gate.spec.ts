import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const KNIP_BIN = path.join(REPO_ROOT, 'node_modules/.bin/knip');
const KNIP_VERSION = '6.49.0';
const KNIP_ARGS: readonly string[] = ['--no-progress'];
const CI_GATES = /^\s*run: pnpm nx run-many -t ([\w,-]+) -p tools /m;
const CHECK_GATES = /\bnx run-many -t ([\w,:-]+)/;
const TYPED_FIXTURES = 'packages/*/test/fixtures/typed/**/*.d.ts';
const DEPENDENCY_FIELDS: readonly string[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
const ALLOWED_IGNORES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '.:ignoreBinaries': ['sqlite3'],
  '.:ignoreDependencies': ['typescript-7', '@rslint/core', 'jscpd'],
  'apps/website:ignoreDependencies': ['@astrojs/check'],
  'packages/*:ignore': ['test/fixtures/typed/**/*.d.ts'],
  'packages/*:ignoreDependencies': ['@better-effect/kernel', 'valibot', '@better-effect/sync'],
  'packages/tools/*:ignoreDependencies': ['@better-effect/tools-test-support'],
});
const FIXTURE_CONFIG = Object.freeze({
  ignoreExportsUsedInFile: true,
  workspaces: { 'packages/*': { entry: ['src/index.ts'], project: ['src/**/*.ts'] } },
});
const HELPER = [
  'export const DEFAULT_LIMIT = 10;',
  'export const used = (count: number): number => count + DEFAULT_LIMIT;',
  '',
].join('\n');

type Files = Readonly<Record<string, string>>;

interface KnipRun {
  readonly status: number | null;
  readonly output: string;
}

function readText(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function readJSON(file: string): unknown {
  return JSON.parse(readText(file));
}

function fieldOf(value: unknown, ...keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) current = isRecord(current) ? current[key] : undefined;
  return current;
}

function ignoreSettings(prefix: string, value: unknown): readonly string[] {
  if (!isRecord(value)) return [];
  return Object.keys(value)
    .filter((key) => key.startsWith('ignore'))
    .map((key) => `${prefix}${key}`);
}

function workspaceEntries(config: unknown): readonly (readonly [string, unknown])[] {
  const configured = fieldOf(config, 'workspaces');
  return isRecord(configured) ? Object.entries(configured) : [];
}

function ignoreKeys(config: unknown): readonly string[] {
  const nested = workspaceEntries(config).flatMap(([name, value]) =>
    ignoreSettings(`${name}:`, value),
  );
  return [...ignoreSettings('', config), ...nested].toSorted();
}

function ignoredValue(config: unknown, key: string): unknown {
  const [workspaceName = '', setting = ''] = key.split(':');
  return fieldOf(config, 'workspaces', workspaceName, setting);
}

function declaredNames(workspaceName: string): ReadonlySet<string> {
  const pattern = path.posix.join(workspaceName, 'package.json');
  const manifests = globSync(pattern, { cwd: REPO_ROOT }).map((file) => readJSON(file));
  return new Set(
    manifests.flatMap((manifest) =>
      DEPENDENCY_FIELDS.flatMap((name) => {
        const listed = fieldOf(manifest, name);
        return isRecord(listed) ? Object.keys(listed) : [];
      }),
    ),
  );
}

function undeclared(key: string): readonly string[] {
  const [workspaceName = ''] = key.split(':');
  const declared = declaredNames(workspaceName);
  return (ALLOWED_IGNORES[key] ?? []).filter((name) => !declared.has(name));
}

function demoPackage(dependencies: Files): string {
  return JSON.stringify({
    name: 'demo',
    private: true,
    type: 'module',
    exports: { '.': './src/index.ts' },
    dependencies,
  });
}

const workspaces: string[] = [];

function workspace(extra: Files, dependencies: Files = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'knip-gate-'));
  workspaces.push(root);
  const files: Files = {
    'knip.json': JSON.stringify(FIXTURE_CONFIG),
    'package.json': JSON.stringify({ name: 'fixture-root', private: true, type: 'module' }),
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    'packages/demo/package.json': demoPackage(dependencies),
    'packages/demo/src/index.ts':
      "import { used } from './helper.ts';\n\nexport const answer = used(1);\n",
    'packages/demo/src/helper.ts': HELPER,
    ...extra,
  };
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

function runKnip(cwd: string): KnipRun {
  const result = spawnSync(KNIP_BIN, [...KNIP_ARGS], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

afterEach(() => {
  for (const root of workspaces.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('[knip-gate] behaviour on fixtures', () => {
  it('[KG-01] invalid: an export that no module imports fails with its name and file', () => {
    const root = workspace({
      'packages/demo/src/helper.ts': `${HELPER}export const stray = 2;\n`,
    });
    const result = runKnip(root);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('stray');
    expect(result.output).toContain('packages/demo/src/helper.ts');
  });

  it('[KG-02] invalid: a file that no module imports fails with its path', () => {
    const root = workspace({ 'packages/demo/src/orphan.ts': 'export const orphan = 1;\n' });
    const result = runKnip(root);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('packages/demo/src/orphan.ts');
  });

  it('[KG-03] invalid: a dependency that no file imports fails with its name', () => {
    const result = runKnip(workspace({}, { pako: '2.1.0' }));
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('pako');
  });

  it('[KG-04] valid: a default that only its own file reads passes', () => {
    const result = runKnip(workspace({}));
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain('Unused');
  });

  it('[KG-05] exceptional: a knip.json that is not valid JSON stops knip with an error code', () => {
    const result = runKnip(workspace({ 'knip.json': '{ not json' }));
    expect(result.status, result.output).toBeGreaterThan(1);
  });
});

describe('[knip-gate] the repository configuration', () => {
  it('[KG-06] valid: the repository wires knip into the check with an exact pin', () => {
    const config = readJSON('knip.json');
    expect(fieldOf(config, 'ignoreExportsUsedInFile')).toBe(true);
    expect(
      workspaceEntries(config)
        .map(([name]) => name)
        .toSorted(),
    ).toEqual(['.', 'apps/website', 'packages/*', 'packages/ai-sdlc/tools/*', 'packages/tools/*']);
    expect(ignoreKeys(config)).toEqual(
      ['ignoreExportsUsedInFile', ...Object.keys(ALLOWED_IGNORES)].toSorted(),
    );
    expect(fieldOf(readJSON('tools/project.json'), 'targets', 'knip')).toEqual({
      cache: false,
      executor: 'nx:run-commands',
      options: { command: ['knip', ...KNIP_ARGS].join(' ') },
    });
    const manifest = readJSON('package.json');
    const check = String(fieldOf(manifest, 'scripts', 'check'));
    expect(CHECK_GATES.exec(check)?.[1]?.split(',')).toContain('knip');
    const workflow = readText('.github/workflows/ci.yml');
    expect(CI_GATES.exec(workflow)?.[1]?.split(',')).toContain('knip');
    expect(fieldOf(manifest, 'devDependencies', 'knip')).toBe('catalog:');
    expect(readText('pnpm-workspace.yaml').split('\n')).toContain(`  knip: ${KNIP_VERSION}`);
  });

  it('[KG-07] valid: the repository checkout has no unused file, export or dependency', () => {
    const result = runKnip(REPO_ROOT);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain('Unused');
    expect(result.output).not.toContain('Configuration hints');
  });

  it('[KG-08] valid: each narrow Knip ignore matches its documented workspace use', () => {
    const config = readJSON('knip.json');
    for (const [key, allowed] of Object.entries(ALLOWED_IGNORES)) {
      expect(ignoredValue(config, key), key).toEqual(allowed);
    }
    const dependencyKeys = Object.keys(ALLOWED_IGNORES).filter((key) =>
      key.endsWith(':ignoreDependencies'),
    );
    expect(dependencyKeys.flatMap((key) => undeclared(key))).toEqual([]);
    const typed = globSync(TYPED_FIXTURES, { cwd: REPO_ROOT });
    expect(typed).not.toEqual([]);
    expect(typed.filter((file) => !/^declare module /m.test(readText(file)))).toEqual([]);
  });
});
