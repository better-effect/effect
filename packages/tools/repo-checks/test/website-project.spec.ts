import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const APP = 'apps/website';
const NX_TIMEOUT_MS = 240_000;
const CATALOG_PINS: readonly string[] = [
  "  '@astrojs/check': 0.9.12",
  "  '@astrojs/starlight': 0.43.2",
  '  astro: 7.4.14',
];
const BANNED_SCRIPTS: readonly string[] = ['check', 'lint', 'format', 'format-check'];
const TARGET_COMMANDS: Readonly<Record<string, string>> = {
  build: 'astro build',
  typecheck: 'astro check',
  test: 'rstest run',
};
const LINT_ORDER: readonly string[] = ['oxlint', 'eslint'];
const BARE_PROJECT_ROOT = /(?:^|\s)\{projectRoot\}\/?(?:\s|$)/;
const NOT_MOVED: readonly string[] = [
  '.github',
  'AGENTS.md',
  'CLAUDE.md',
  'LICENSE',
  '.oxfmtrc.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
];
const TEST_FOLDER_RULE = '!{projectRoot}/test/**/*';
const RULES_FILE_INPUT = '{workspaceRoot}/docs/rules/lint-rules.md';
const API_PAGES_INPUT = '{workspaceRoot}/packages/*/docs/*.md';
const GUIDE_INPUT = '{workspaceRoot}/docs/site/nav/guide.json';

const textOf = (relative: string): string => readFileSync(path.join(ROOT, relative), 'utf8');

const jsonOf = (relative: string): unknown => JSON.parse(textOf(relative));

const property = (value: unknown, key: string): unknown =>
  isRecord(value) ? Reflect.get(value, key) : undefined;

const stringsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const commandOf = (entry: unknown): string =>
  typeof entry === 'string' ? entry : String(property(entry, 'command'));

const targetOf = (name: string): unknown =>
  property(property(jsonOf(`${APP}/project.json`), 'targets'), name);

const nxIgnored = (files: readonly string[]): ReadonlySet<string> => {
  const excludes = `core.excludesFile=${path.join(ROOT, '.nxignore')}`;
  const run = spawnSync('git', ['-c', excludes, 'check-ignore', '--no-index', '--stdin', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    input: files.join('\0'),
  });
  if (run.status !== 0 && run.status !== 1) {
    assert.fail(run.error?.message ?? `exit ${String(run.status)}: ${run.stderr}`);
  }
  return new Set(run.stdout.split('\0'));
};

const otherProjectFiles = (files: readonly string[]): readonly string[] => {
  const found = [...new Set(files)].filter(
    (file) => path.basename(file) === 'project.json' && !file.startsWith('apps/'),
  );
  const ignored = nxIgnored(found);
  return found.filter((file) => !ignored.has(file));
};

const otherProjectNames = (): readonly string[] =>
  otherProjectFiles(
    execFileSync('git', ['ls-files', '--', '*project.json'], { cwd: ROOT, encoding: 'utf8' }).split(
      '\n',
    ),
  )
    .map((file) => property(jsonOf(file), 'name'))
    .filter((name): name is string => typeof name === 'string');

const lintCommands = (): readonly string[] => {
  const options = property(targetOf('lint'), 'options');
  const list: unknown = property(options, 'commands');
  const single: unknown = property(options, 'command');
  const entries = Array.isArray(list) ? list : [single];
  return entries.map(commandOf);
};

describe('website project', () => {
  it('[WP-01] the workspace lists the apps folder and pins the site toolchain', () => {
    const workspace = textOf('pnpm-workspace.yaml');
    expect(workspace).toMatch(/^ {2}- apps\/\*$/m);
    for (const pin of CATALOG_PINS) expect(workspace.split('\n'), pin).toContain(pin);
    expect(workspace.split('\n')).toContain('  sharp: true');
  });

  it('[WP-02] the manifest is private, names the site and takes every tool from the catalog', () => {
    const manifest = jsonOf(`${APP}/package.json`);
    expect(property(manifest, 'private')).toBe(true);
    expect(property(manifest, 'name')).toBe('better-effect-website');
    expect(property(manifest, 'type')).toBe('module');
    expect(property(property(manifest, 'engines'), 'node')).toBe('>=24');
    const dependencies = property(manifest, 'devDependencies');
    expect(Object.keys(isRecord(dependencies) ? dependencies : {}).length).toBeGreaterThan(0);
    for (const [name, version] of Object.entries(isRecord(dependencies) ? dependencies : {})) {
      expect(version, name).toBe('catalog:');
    }
    const scripts = property(manifest, 'scripts');
    for (const banned of BANNED_SCRIPTS) expect(property(scripts, banned), banned).toBeUndefined();
  });

  it('[WP-03] the project is an application with the app tags and the astro and rstest targets', () => {
    const project = jsonOf(`${APP}/project.json`);
    expect(property(project, 'projectType')).toBe('application');
    expect(property(project, 'tags')).toEqual(['scope:app', 'type:app']);
    for (const [name, command] of Object.entries(TARGET_COMMANDS)) {
      const options = property(targetOf(name), 'options');
      expect(property(options, 'command'), name).toBe(command);
      expect(property(options, 'cwd'), name).toBe('{projectRoot}');
    }
  });

  it('[WP-04] the lint target runs oxlint, then eslint, and never points eslint at the project root', () => {
    const commands = lintCommands();
    const order = LINT_ORDER.map((tool) => commands.findIndex((command) => command.includes(tool)));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].toSorted((left, right) => left - right));
    for (const command of commands.filter((entry) => !entry.includes('oxlint'))) {
      expect(command).not.toMatch(BARE_PROJECT_ROOT);
    }
  });

  it('[WP-05] a change to a spec does not rebuild the site and a change to the source does', () => {
    const own = property(targetOf('build'), 'inputs');
    const nx = jsonOf('nx.json');
    const defaults = property(property(property(nx, 'targetDefaults'), 'build'), 'inputs');
    expect(stringsOf(own ?? defaults)).toEqual([
      'production',
      '^production',
      RULES_FILE_INPUT,
      API_PAGES_INPUT,
      GUIDE_INPUT,
    ]);
    const production = stringsOf(property(property(nx, 'namedInputs'), 'production'));
    expect(production).toContain(TEST_FOLDER_RULE);
    expect(production).toContain('default');
  });

  it('[WP-06] the generated folders are ignored', () => {
    const lines = textOf(`${APP}/.gitignore`).split('\n');
    expect(lines).toContain('.astro/');
    expect(lines).toContain('.tmp/');
  });

  it('[WP-07][regression] none of the files that the root already provides is copied into the app', () => {
    const present = readdirSync(path.join(ROOT, APP));
    expect(present.filter((name) => NOT_MOVED.includes(name))).toEqual([]);
    expect(readdirSync(path.join(ROOT, APP, 'test'))).not.toContain('bootstrap.feature.md');
  });

  it(
    '[WP-08] the workspace lists the website and every project that has a project file outside apps',
    () => {
      const parsed: unknown = JSON.parse(
        execFileSync('pnpm', ['nx', 'show', 'projects', '--json'], {
          cwd: ROOT,
          encoding: 'utf8',
        }),
      );
      const listed = stringsOf(parsed);
      expect(listed.length).toBeGreaterThan(1);
      expect(listed.toSorted()).toEqual([...otherProjectNames(), 'website'].toSorted());
    },
    NX_TIMEOUT_MS,
  );

  it('[WP-10] the project scan leaves out the project files that Nx ignores', () => {
    const ignored = [
      'packages/lint/test/fixtures/probe/project.json',
      'tools/fixtures/lint-parity/probe/project.json',
    ];
    expect(otherProjectFiles(ignored)).toEqual([]);
  });

  it('[WP-11][regression] the scan keeps each other project file outside apps once', () => {
    const projects = [
      'tools/project.json',
      'packages/core/project.json',
      'packages/tools/repo-checks/project.json',
      'ze-factory/domain/state/project.json',
      'tools/fixtures/project.json',
      'tools/fixtures/sample/project.json',
      'packages/core/test/fixtures/project.json',
    ];
    expect(
      otherProjectFiles([
        ...projects,
        ...projects,
        'apps/website/project.json',
        'tools/fixtures/sample/not-project.json',
      ]),
    ).toEqual(projects);
  });

  it('[WP-09] a change to the generated rules file runs the site tests again', () => {
    const own = property(targetOf('test'), 'inputs');
    const defaults = property(
      property(property(jsonOf('nx.json'), 'targetDefaults'), 'test'),
      'inputs',
    );
    expect(stringsOf(own ?? defaults)).toEqual(
      expect.arrayContaining([
        'default',
        '^production',
        RULES_FILE_INPUT,
        API_PAGES_INPUT,
        GUIDE_INPUT,
      ]),
    );
  });
});
