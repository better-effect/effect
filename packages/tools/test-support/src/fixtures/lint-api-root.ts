import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';
import { unreachable } from '@better-effect/core';
import { removeTemporaryFolders, temporaryFolder } from './temporary-folders.ts';

export interface FixturePackage {
  readonly files: Readonly<Record<string, string>>;
  readonly exports?: Readonly<Record<string, string>>;
  readonly publishExports?: readonly string[];
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly fields?: Readonly<Record<string, unknown>>;
}

const BASE_CONFIG_VARIABLE = 'FIXTURE_BASE_CONFIG';
const PACKAGES_FOLDER_VARIABLE = 'FIXTURE_PACKAGES_FOLDER';
const ROOT_GROUP = 'lint-api';
const DEFAULT_EXPORTS: Readonly<Record<string, string>> = Object.freeze({
  '.': './src/index.ts',
  './package.json': './package.json',
});

function settingOf(name: string): string {
  return env[name] ?? unreachable(`set ${name} in the env option of the rstest config`);
}

interface PublishedExport {
  readonly types: string;
  readonly import: string;
  readonly default: string;
}

function publishedShape(source: string): string | PublishedExport {
  if (source.endsWith('.json')) return source;
  const file = source.replace(/^\.\/src\//, '').replace(/\.ts$/, '');
  return {
    types: `./dist/${file}.d.ts`,
    import: `./dist/${file}.js`,
    default: `./dist/${file}.js`,
  };
}

function workspaceShape(source: string): unknown {
  const published = publishedShape(source);
  return typeof published === 'string'
    ? published
    : { '@better-effect/source': source, ...published };
}

function sourceOf(exportMap: Readonly<Record<string, string>>, subpath: string): string {
  return exportMap[subpath] ?? unreachable(`publishExports names "${subpath}", not in exports`);
}

function manifestOf(name: string, fixture: FixturePackage): Readonly<Record<string, unknown>> {
  if (fixture.manifest !== undefined) return fixture.manifest;
  const exportMap = fixture.exports ?? DEFAULT_EXPORTS;
  const published = fixture.publishExports ?? Object.keys(exportMap);
  const generated = {
    name: `@better-effect/${name}`,
    type: 'module',
    exports: Object.fromEntries(
      Object.entries(exportMap).map(([subpath, source]) => [subpath, workspaceShape(source)]),
    ),
    publishConfig: {
      exports: Object.fromEntries(
        published.map((subpath) => [subpath, publishedShape(sourceOf(exportMap, subpath))]),
      ),
    },
  };
  return { ...generated, ...fixture.fields };
}

function writeText(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function writePackage(root: string, name: string, fixture: FixturePackage): void {
  const folder = path.join(root, settingOf(PACKAGES_FOLDER_VARIABLE), name);
  writeText(path.join(folder, 'package.json'), JSON.stringify(manifestOf(name, fixture), null, 2));
  for (const [relative, content] of Object.entries(fixture.files)) {
    writeText(path.join(folder, relative), content);
  }
}

export function createFixtureRoot(
  packages: Readonly<Record<string, string | FixturePackage>>,
): string {
  const root = temporaryFolder(ROOT_GROUP);
  const baseConfig = settingOf(BASE_CONFIG_VARIABLE);
  copyFileSync(baseConfig, path.join(root, path.basename(baseConfig)));
  for (const [name, value] of Object.entries(packages)) {
    writePackage(
      root,
      name,
      typeof value === 'string' ? { files: { 'src/index.ts': value } } : value,
    );
  }
  return root;
}

export function removeFixtureRoots(): void {
  removeTemporaryFolders(ROOT_GROUP);
}
