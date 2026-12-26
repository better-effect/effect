import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { rowOf } from '@better-effect/lint';
import {
  changedHints,
  discoveredScopes,
  on,
  renderOxlintrc,
  repoLint,
  rootFiles,
  rowBuilders,
  scopedSettings,
  workspacePackages,
} from '../src/index.ts';
import type { LintConfig, LintDiscovery, OxlintStatics } from '../src/index.ts';
import { argsOf } from '../src/run.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function makeTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'lint-config-'));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

const WORKSPACE = 'workspace.yaml';
const DISCOVERY: LintDiscovery = {
  workspaceFile: WORKSPACE,
  packagesFolders: ['libs'],
  sourceGlob: 'src/**/*.ts',
  rootLocationFiles: ['README.md', 'MISSING.md'],
  layoutReaders: ['libs/reader'],
  names: { packageSources: 'sources', topLevelFolders: 'folders', rootFiles: 'files' },
};
const TREE = {
  [WORKSPACE]: 'packages:\n  - libs/*\n  - apps/one\n\ncatalog:\n  - ignored\n',
  'README.md': '',
  'libs/a/package.json': '{}',
  'libs/reader/package.json': '{}',
  'libs/no-manifest/index.ts': '',
  'apps/one/package.json': '{}',
};

const STATICS: OxlintStatics = {
  $schema: 'schema.json',
  plugins: ['eslint'],
  jsPlugins: [],
  categories: { correctness: 'off' },
  env: {},
  ignorePatterns: [],
  options: {},
};

const SCOPE_NAMES = ['ts', 'sources', 'folders', 'files'] as const;
type Name = (typeof SCOPE_NAMES)[number];

const CONFIG: LintConfig<Name> = {
  scopeNames: SCOPE_NAMES,
  staticScopes: { ts: ['**/*.ts'] },
  discovery: DISCOVERY,
  order: [['ts']],
  ruleSettings: {},
  ruleOverrides: { 'no-eval': [on(['ts'])] },
  borrowed: [],
  oxlint: STATICS,
  topLevelScope: 'ts',
};

describe('[lint-config] the repository lint config builder', () => {
  it('[LCP-01] the workspace packages are the folders with a manifest under the packages folder', () => {
    const root = makeTree(TREE);
    expect(workspacePackages(root, WORKSPACE, ['libs'])).toStrictEqual(['libs/a', 'libs/reader']);
  });

  it('[LCP-02] the discovered scopes skip the layout readers and keep only the root files that exist', () => {
    const root = makeTree(TREE);
    const scopes = discoveredScopes(root, DISCOVERY);
    expect(scopes['sources']).toStrictEqual(['libs/a/src/**/*.ts']);
    expect(scopes['files']).toStrictEqual(['README.md']);
    expect(scopes['folders']).toStrictEqual(['apps', 'libs']);
    expect(rootFiles(root, ['MISSING.md'])).toStrictEqual([]);
  });

  it('[LCP-03] the oxlint config puts the blocks of the top-level files in rules and the others in overrides', () => {
    const text = renderOxlintrc(
      [
        { files: ['**/*.ts'], rules: { 'no-eval': 'error' } },
        { files: ['**/test/**'], rules: { 'no-eval': 'off' } },
      ],
      STATICS,
      ['**/*.ts'],
    );
    expect(JSON.parse(text)).toStrictEqual({
      ...STATICS,
      rules: { 'no-eval': 'error' },
      overrides: [{ files: ['**/test/**'], rules: { 'no-eval': 'off' } }],
    });
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('[LCP-15] the oxlint config lists the plugin rules first and sorted by id over all top-level blocks, and keeps the order of the other rules', () => {
    const text = renderOxlintrc(
      [
        { rules: { '@better-effect/b': 'error', 'no-var': 'error', '@better-effect/a': 'warn' } },
        {
          files: ['**/*.ts'],
          rules: { '@better-effect/aa': 'error', 'no-eval': 'warn', '@better-effect/b': 'off' },
        },
        {
          files: ['**/test/**'],
          rules: {
            '@better-effect-x/a': 'off',
            '@better-effect/d': 'off',
            '@better-effect/c': 'off',
          },
        },
      ],
      STATICS,
      ['**/*.ts'],
    );
    const rules =
      '{"@better-effect/a":"warn","@better-effect/aa":"error","@better-effect/b":"off","no-var":"error","no-eval":"warn"}';
    const override =
      '{"@better-effect/c":"off","@better-effect/d":"off","@better-effect-x/a":"off"}';
    const compact = JSON.stringify(JSON.parse(text));
    expect(compact).toContain(`"rules":${rules},"overrides"`);
    expect(compact).toContain(`"rules":${override}}]`);
  });

  it('[LCP-04] the command takes the root, the config module and the output file, and nothing else', () => {
    expect(argsOf(['--root', '.', '--config', 'c.ts', '--out', 'o.json'])).toStrictEqual({
      root: '.',
      config: 'c.ts',
      out: 'o.json',
    });
    expect(argsOf(['--root', '.', '--config', 'c.ts'])).toBeUndefined();
    expect(
      argsOf(['--root', '.', '--config', 'c.ts', '--out', 'o.json', '--x', 'y']),
    ).toBeUndefined();
  });

  it('[LCP-05] repoLint joins the discovered and the static scopes in the order of the scope names', () => {
    const lint = repoLint(makeTree(TREE), CONFIG);
    expect(Object.keys(lint.scopes)).toStrictEqual([...SCOPE_NAMES]);
    expect(lint.scopes.sources).toStrictEqual(['libs/a/src/**/*.ts']);
    expect(lint.scopes.ts).toStrictEqual(['**/*.ts']);
    expect(lint.unknownSettingIDs()).toStrictEqual([]);
  });

  it('[LCP-06] an override replaces the default settings of its row, and an unknown rule id fails at once', () => {
    const lint = repoLint(makeTree(TREE), CONFIG);
    const row = rowOf('no-eval');
    expect(row).toBeDefined();
    if (row !== undefined) expect(lint.settingsOf(row)).toStrictEqual([on(['ts'])]);
    expect(() =>
      repoLint(makeTree(TREE), { ...CONFIG, ruleSettings: { 'no-such-rule': [] } }),
    ).toThrow('no-such-rule');
  });

  it('[LCP-07] the generated oxlint config of repoLint keeps the statics and holds the root rules', () => {
    const parsed: unknown = JSON.parse(repoLint(makeTree(TREE), CONFIG).renderOxlintrc());
    expect(parsed).toMatchObject(STATICS);
    const rules: unknown = Reflect.get(Object(parsed), 'rules');
    const names = typeof rules === 'object' && rules !== null ? Object.keys(rules) : [];
    expect(names.length).toBeGreaterThan(0);
  });

  it('[LCP-08] changedHints gives one fix text per borrowed rule', () => {
    const hints = changedHints();
    expect(Object.values(hints).length).toBeGreaterThan(0);
    expect(Object.values(hints).every((hint) => typeof hint === 'string')).toBe(true);
  });

  it('[LCP-09] the row builders set the host and the scopes of each kind of borrowed row', () => {
    const { plain, specRule, limit } = rowBuilders({
      ts: ['ts'],
      code: ['code'],
      lib: ['lib'],
      specFiles: ['specs'],
    });
    expect(plain('x', ['oxlint'])).toStrictEqual({
      id: 'x',
      host: ['oxlint'],
      internal: [on(['ts'])],
    });
    expect(specRule('y', [1])).toStrictEqual({
      id: 'y',
      host: ['eslint'],
      internal: [on(['specs'], [1])],
    });
    expect(limit('z', 10, 8).internal).toStrictEqual([on(['code'], [10]), on(['lib'], [8])]);
    expect(limit('z', 10).internal).toStrictEqual([on(['code'], [10])]);
  });

  it('[LCP-10] the scoped settings turn a rule off for the tests and on for the sources only', () => {
    const scoped = scopedSettings({ test: ['test'], sources: ['src'], tooling: ['tooling'] });
    expect(scoped.testOff('why')).toStrictEqual({
      gate: 'root',
      level: 'off',
      files: ['test'],
      reason: 'why',
    });
    expect(scoped.sourcesOnly).toStrictEqual([
      { gate: 'changed', level: 'off' },
      { gate: 'changed', level: 'error', files: ['src'] },
    ]);
    expect(scoped.runtimeSourcesOnly).toStrictEqual([
      ...scoped.sourcesOnly,
      { gate: 'changed', level: 'off', files: ['tooling'] },
    ]);
  });
});

const DEEP_WORKSPACE = 'packages:\n  - libs/*\n  - zf/*/*\n  - apps/one\n';
const DEEP_TREE = {
  [WORKSPACE]: DEEP_WORKSPACE,
  'libs/a/package.json': '{}',
  'zf/b/y/package.json': '{}',
  'zf/a/x/package.json': '{}',
  'zf/a/no-manifest/index.ts': '',
  'zf/a/node_modules/package.json': '{}',
  'zf/.hidden/z/package.json': '{}',
  'zf/c/.dot/package.json': '{}',
  'apps/one/package.json': '{}',
};

describe('lint discovery: unit tests generated from this BDD description: Given a workspace file that lists globs with a star at any depth and several package folders, When the packages and the scopes are discovered, Then each folder with a manifest is found once and sorted, a missing folder is skipped, and the sources scope and the folders scope hold the new folder (LCP-11, LCP-12, LCP-13, LCP-14)', () => {
  it('[LCP-11] a glob with two stars finds each folder that holds a manifest, sorted, and several packages folders combine without duplicates (valid)', () => {
    const root = makeTree(DEEP_TREE);
    expect(workspacePackages(root, WORKSPACE, ['zf'])).toStrictEqual(['zf/a/x', 'zf/b/y']);
    expect(workspacePackages(root, WORKSPACE, ['libs', 'zf'])).toStrictEqual([
      'libs/a',
      'zf/a/x',
      'zf/b/y',
    ]);
    expect(workspacePackages(root, WORKSPACE, ['zf', 'libs', 'zf'])).toStrictEqual([
      'libs/a',
      'zf/a/x',
      'zf/b/y',
    ]);
  });

  it('[LCP-12] a folder without a manifest, a node_modules folder and a dot-folder are skipped under a two-star glob (invalid)', () => {
    const root = makeTree(DEEP_TREE);
    const found = workspacePackages(root, WORKSPACE, ['zf']);
    expect(found).not.toContain('zf/a/no-manifest');
    expect(found).not.toContain('zf/a/node_modules');
    expect(found).not.toContain('zf/.hidden/z');
    expect(found).not.toContain('zf/c/.dot');
  });

  it('[LCP-13] a two-star glob whose folder does not exist gives no package and does not throw, and a packages folder that no glob names gives none (exceptional)', () => {
    const root = makeTree({ [WORKSPACE]: DEEP_WORKSPACE, 'libs/a/package.json': '{}' });
    expect(workspacePackages(root, WORKSPACE, ['zf'])).toStrictEqual([]);
    expect(workspacePackages(root, WORKSPACE, ['libs'])).toStrictEqual(['libs/a']);
    expect(workspacePackages(root, WORKSPACE, ['elsewhere'])).toStrictEqual([]);
    expect(workspacePackages(root, WORKSPACE, [])).toStrictEqual([]);
  });

  it('[LCP-14] the discovered scopes with two packages folders put the zf sources in the sources scope and zf in the folders scope (valid)', () => {
    const root = makeTree({ ...DEEP_TREE, 'README.md': '' });
    const scopes = discoveredScopes(root, { ...DISCOVERY, packagesFolders: ['libs', 'zf'] });
    expect(scopes['sources']).toStrictEqual([
      'libs/a/src/**/*.ts',
      'zf/a/x/src/**/*.ts',
      'zf/b/y/src/**/*.ts',
    ]);
    expect(scopes['folders']).toContain('zf');
    expect(scopes['folders']).toContain('libs');
    expect(scopes['files']).toStrictEqual(['README.md']);
  });
});
