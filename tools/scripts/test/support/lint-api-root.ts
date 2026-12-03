// Temporary repository roots for the `lint:api` specs (LA-01 to LA-09 and every later rule spec).
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** One package of a fixture root. */
export interface FixturePackage {
  /** Files written into the package folder, by relative path, exactly as given. */
  readonly files: Readonly<Record<string, string>>;
  /** Export map: subpath to a `./src/<file>.ts` source, or to a `.json` file kept as a plain string. */
  readonly exports?: Readonly<Record<string, string>>;
  /** Keys of the export map that `publishConfig.exports` holds; every key when left out. */
  readonly publishExports?: readonly string[];
  /** A whole `package.json` written as given, for private packages and broken export maps. */
  readonly packageJson?: Readonly<Record<string, unknown>>;
  /** Top-level `package.json` fields set on the generated manifest, such as `version` and `description`. */
  readonly fields?: Readonly<Record<string, unknown>>;
}

const BASE_CONFIG = path.resolve(import.meta.dirname, '../../../../tsconfig.base.json');
const DEFAULT_EXPORTS: Readonly<Record<string, string>> = {
  '.': './src/index.ts',
  './package.json': './package.json',
};
const roots: string[] = [];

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
  const source = exportMap[subpath];
  if (source === undefined) throw new Error(`publishExports names "${subpath}", not in exports`);
  return source;
}

function manifestOf(name: string, fixture: FixturePackage): Readonly<Record<string, unknown>> {
  if (fixture.packageJson !== undefined) return fixture.packageJson;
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
  const folder = path.join(root, 'packages', name);
  writeText(path.join(folder, 'package.json'), JSON.stringify(manifestOf(name, fixture), null, 2));
  for (const [relative, content] of Object.entries(fixture.files)) {
    writeText(path.join(folder, relative), content);
  }
}

/** A temporary root with the repository's `tsconfig.base.json`; a string package is its `src/index.ts`. */
export function createFixtureRoot(
  packages: Readonly<Record<string, string | FixturePackage>>,
): string {
  const root = mkdtempSync(path.join(tmpdir(), 'lint-api-'));
  roots.push(root);
  copyFileSync(BASE_CONFIG, path.join(root, 'tsconfig.base.json'));
  for (const [name, value] of Object.entries(packages)) {
    writePackage(
      root,
      name,
      typeof value === 'string' ? { files: { 'src/index.ts': value } } : value,
    );
  }
  return root;
}

/** Removes every root this module created. */
export function removeFixtureRoots(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}
