import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { expandScope } from '../../../../lint/src/repo/scopes.ts';
import { rootFiles, topLevelFolders, workspacePackages } from '@better-effect/tools-lint-config';
import { PACKAGE_SRC } from '../../../../../tools/config/lint/scope-names.ts';
import { DISCOVERY } from '../../../../../tools/config/lint/scopes.ts';
import { publicExportsOf } from '../../../../../tools/scripts/changed-lint-public.ts';
import { REPO_ROOT, REPO_SCOPES, renderOxlintrc, repoRootBlocks } from './repo-scopes.ts';

const OXLINTRC = '.oxlintrc.json';
const REPO_CHECKS = 'packages/tools/repo-checks';
const PACKAGES = (): readonly string[] =>
  workspacePackages(REPO_ROOT, DISCOVERY.workspaceFile, DISCOVERY.packagesFolders);
const REGENERATE = 'pnpm run gen:lint-config';
const STATIC_OXLINT_KEYS: readonly string[] = [
  'plugins',
  'jsPlugins',
  'categories',
  'env',
  'ignorePatterns',
  'extends',
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const firstDifference = (generated: string, checkedIn: string): string => {
  const left = generated.split('\n');
  const right = checkedIn.split('\n');
  const at = left.findIndex((line, index) => line !== right[index]);
  return at === -1 ? '' : `${OXLINTRC} line ${String(at + 1)}: ${REGENERATE}`;
};

const checkedInText = (): string => readFileSync(path.join(REPO_ROOT, OXLINTRC), 'utf8');

const keysOf = (rules: unknown): readonly string[] => (isRecord(rules) ? Object.keys(rules) : []);

const isPluginId = (id: string): boolean => id.startsWith('@better-effect/');

const inputRuleKeys = (): readonly (readonly string[])[] => {
  const blocks = repoRootBlocks('oxlint');
  const isTopLevel = ({ files }: (typeof blocks)[number]): boolean =>
    files === undefined || JSON.stringify(files) === JSON.stringify(REPO_SCOPES.ts);
  const joined = Object.fromEntries(
    blocks.filter(isTopLevel).flatMap((block) => Object.entries(block.rules)),
  );
  const others = blocks.filter((block) => !isTopLevel(block)).map((block) => block.rules);
  return [joined, ...others].map(keysOf);
};

describe('[lint-config] the repository lint config joins the rows with the repository scopes', () => {
  it('[RC-09] the generated oxlint config is the checked-in .oxlintrc.json', () => {
    const generated = renderOxlintrc();
    const checkedIn = checkedInText();
    expect(generated === checkedIn, firstDifference(generated, checkedIn)).toBe(true);
  });

  it('[RC-10] the generated oxlint config is valid JSON and keeps the static parts of the checked-in file', () => {
    const generated: unknown = JSON.parse(renderOxlintrc());
    const checkedIn: unknown = JSON.parse(checkedInText());
    expect(isRecord(generated) && isRecord(checkedIn)).toBe(true);
    if (isRecord(generated) && isRecord(checkedIn)) {
      for (const key of STATIC_OXLINT_KEYS) {
        expect({ key, value: generated[key] }).toStrictEqual({ key, value: checkedIn[key] });
      }
    }
  });

  it('[CDR-22] the generated oxlint config lists the plugin rules sorted by id and keeps the order of the other rules, in rules and in each override', () => {
    const generated: unknown = JSON.parse(renderOxlintrc());
    const config = isRecord(generated) ? generated : {};
    const overrides: readonly unknown[] = Array.isArray(config['overrides'])
      ? config['overrides']
      : [];
    const written = [config, ...overrides].map((entry) =>
      keysOf(isRecord(entry) ? entry['rules'] : undefined),
    );
    const lists = written.map((ids) => ids.filter(isPluginId));
    expect(lists[0]?.length).toBeGreaterThan(0);
    expect(lists).toStrictEqual(lists.map((ids) => [...ids].toSorted()));
    const otherKeys = (entries: readonly (readonly string[])[]): readonly (readonly string[])[] =>
      entries.map((ids) => ids.filter((id) => !isPluginId(id)));
    expect(otherKeys(written)).toStrictEqual(otherKeys(inputRuleKeys()));
  });

  it('[LC-07] the generated oxlint config gives no-comments the public exports of the repository, once', () => {
    const generated: unknown = JSON.parse(renderOxlintrc());
    const rules: unknown = Reflect.get(Object(generated), 'rules');
    const publicExports = publicExportsOf(REPO_ROOT);
    expect(Object.keys(publicExports)).toContain('packages/kernel/src/run-main.ts');
    expect(Reflect.get(Object(rules), '@better-effect/no-comments')).toStrictEqual([
      'warn',
      { publicExports },
    ]);
    expect(Reflect.get(Object(rules), '@better-effect/see-link-resolves')).toBe('error');
  });

  it('[LC-01] no-io-outside-op: package and tool package sources on, the kernel off', () => {
    expect(expandScope(['src', 'tool-package-src'], REPO_SCOPES)).toStrictEqual([
      'packages/*/src/**/*.ts',
      'packages/tools/*/src/**/*.ts',
      'ze-factory/*/*/src/**/*.ts',
    ]);
    expect(REPO_SCOPES.kernel).toStrictEqual(['packages/kernel/**']);
  });

  it('[LC-02] no-repo-paths covers the src of every workspace package under packages but repo-checks, published or private, and the top-level folders', () => {
    const globs = expandScope(PACKAGE_SRC, REPO_SCOPES);
    expect(globs).toContain('packages/lint/src/**/*.ts');
    expect(globs).toContain('packages/cli/src/**/*.ts');
    expect(globs).toContain('packages/kit/src/**/*.ts');
    expect(globs).toContain('ze-factory/adapters/telemetry/src/**/*.ts');
    expect(globs).toContain('ze-factory/support/process-docs/src/**/*.ts');
    expect(
      globs.filter((glob) => !glob.startsWith('packages/') && !glob.startsWith('ze-factory/')),
    ).toStrictEqual([]);
    expect(globs).toStrictEqual(
      PACKAGES()
        .filter((folder) => folder !== REPO_CHECKS)
        .map((folder) => `${folder}/src/**/*.ts`),
    );
    expect(REPO_SCOPES['root-files']).toStrictEqual(
      rootFiles(REPO_ROOT, DISCOVERY.rootLocationFiles),
    );
    expect(REPO_SCOPES['root-files']).toStrictEqual(
      expect.arrayContaining(['AGENTS.md', 'CLAUDE.md', 'nx.json', 'pnpm-workspace.yaml']),
    );
    expect(REPO_SCOPES['top-level-folders']).toStrictEqual(
      expect.arrayContaining(['ai-sdlc', 'docs', 'packages', 'tools']),
    );
  });

  it('[LC-03] the top-level folders are the tracked folders and the workspace folders, sorted, with no dot-folder', () => {
    const folders = topLevelFolders(REPO_ROOT, DISCOVERY.workspaceFile);
    expect(folders).toStrictEqual([...folders].toSorted());
    expect(folders).toContain('apps');
    expect(
      folders.filter((folder) => folder.startsWith('.') || folder === 'node_modules'),
    ).toStrictEqual([]);
  });

  it('[LC-06] repo-checks is the one workspace package whose src may name repository paths', () => {
    expect(PACKAGES()).toContain(REPO_CHECKS);
    expect(DISCOVERY.layoutReaders).toStrictEqual([REPO_CHECKS]);
    expect(expandScope(PACKAGE_SRC, REPO_SCOPES)).not.toContain(`${REPO_CHECKS}/src/**/*.ts`);
  });

  it('[LC-07] the top-level folders hold ze-factory, and the discovery reads the packages folder and the ze-factory folder (valid)', () => {
    expect(DISCOVERY.packagesFolders).toStrictEqual(['packages', 'ze-factory']);
    expect(REPO_SCOPES['top-level-folders']).toContain('ze-factory');
    expect(topLevelFolders(REPO_ROOT, DISCOVERY.workspaceFile)).toContain('ze-factory');
  });

  it('[LC-08] each ze-factory package folder with a manifest has its src glob in package-src, and no ze-factory glob there lacks a manifest (valid, invalid)', () => {
    const globs = expandScope(PACKAGE_SRC, REPO_SCOPES);
    const zeFactory = path.join(REPO_ROOT, 'ze-factory');
    const manifested = (folder: string): boolean =>
      existsSync(path.join(REPO_ROOT, folder, 'package.json'));
    const folders = existsSync(zeFactory)
      ? readdirSync(zeFactory, { withFileTypes: true })
          .filter((group) => group.isDirectory())
          .flatMap((group) =>
            readdirSync(path.join(zeFactory, group.name), { withFileTypes: true })
              .filter((entry) => entry.isDirectory())
              .map((entry) => `ze-factory/${group.name}/${entry.name}`),
          )
          .filter(manifested)
      : [];
    expect(folders.filter((folder) => !globs.includes(`${folder}/src/**/*.ts`))).toStrictEqual([]);
    const listed = globs
      .filter((glob) => glob.startsWith('ze-factory/'))
      .map((glob) => glob.replace('/src/**/*.ts', ''));
    expect(listed.filter((folder) => !manifested(folder))).toStrictEqual([]);
  });

  it('[LC-09] each module of the airlock-modules scope is a file of the repository', () => {
    const missing = REPO_SCOPES['airlock-modules'].filter(
      (entry) => !existsSync(path.join(REPO_ROOT, `${entry}.ts`)),
    );
    expect(missing).toStrictEqual([]);
  });

  it('[LC-04] no-duplicate-error-name gets the source globs and the named-error modules', () => {
    expect(REPO_SCOPES.src).toStrictEqual(['packages/*/src/**/*.ts']);
    expect(REPO_SCOPES['named-error-modules']).toStrictEqual([
      '@better-effect/kernel',
      'packages/kernel/src/named-error',
    ]);
  });
});
