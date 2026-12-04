import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';

export type PackageKind = 'core' | 'package' | 'plugin';

export interface PackageOptions {
  readonly name: string;
  readonly kind: PackageKind;
  readonly peers: readonly string[];
  readonly description: string;
}

export interface RenderedFile {
  readonly path: string;
  readonly content: string;
}

export class UsageError extends Error {}

/** The version a new package starts at; `release:version` keeps it at the group version. */
const SCAFFOLD_VERSION = '0.1.0-alpha.0';
const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const KINDS: readonly string[] = ['core', 'package', 'plugin'];

function isKind(value: string): value is PackageKind {
  return KINDS.includes(value);
}

const MAX_WIDTH = 100;
const ITEM = String.raw`(?:"[^"\n]*"|\{ "path": "[^"\n]*" \})`;
const ARRAY_PATTERN = new RegExp(
  String.raw`^([ ]*(?:"[^"\n]*": )?)\[\n\s+((?:${ITEM},?\n\s+)*${ITEM})\n\s+\](,?)$`,
  'gm',
);

/**
 * 2-space JSON in the repo formatter's style: `{ "path": ... }` objects and arrays that fit in
 * 100 columns stay on one line. Manifests keep arrays expanded (`compact: false`), as oxfmt does.
 */
function toJson(value: unknown, compact = true): string {
  const raw = JSON.stringify(value, null, 2);
  if (!compact) {
    return `${raw}\n`;
  }
  const text = raw
    .replace(/\{\n\s+("path": "[^"\n]*")\n\s+\}/g, '{ $1 }')
    .replace(ARRAY_PATTERN, (match, prefix: string, items: string, comma: string) => {
      const line = `${prefix}[${items.replace(/,\n\s+/g, ', ')}]${comma}`;
      return line.length <= MAX_WIDTH ? line : match;
    });
  return `${text}\n`;
}

function npmName(options: PackageOptions): string {
  return options.kind === 'plugin' ? options.name : `@better-effect/${options.name}`;
}

function entryExports(subpath: string, withSource: boolean): Readonly<Record<string, string>> {
  const base = {
    types: `./dist/${subpath}.d.ts`,
    import: `./dist/${subpath}.js`,
    default: `./dist/${subpath}.js`,
  };
  return withSource ? { '@better-effect/source': `./src/${subpath}.ts`, ...base } : base;
}

function manifest(options: PackageOptions): string {
  const peers = [...options.peers].sort();
  const peerEntries = (range: string): Readonly<Record<string, string>> =>
    Object.fromEntries(peers.map((peer) => [`@better-effect/${peer}`, range]));
  return toJson(
    {
      name: npmName(options),
      version: SCAFFOLD_VERSION,
      description: options.description,
      license: 'MIT',
      files: ['dist', 'README.md'],
      type: 'module',
      sideEffects: false,
      exports: {
        '.': entryExports('index', true),
        './package.json': './package.json',
      },
      publishConfig: {
        exports: {
          '.': entryExports('index', false),
          './package.json': './package.json',
        },
      },
      ...(peers.length > 0
        ? {
            devDependencies: peerEntries('workspace:*'),
            peerDependencies: peerEntries('workspace:^'),
          }
        : {}),
      engines: { node: '>=24' },
    },
    false,
  );
}

function project(options: PackageOptions): string {
  const plugin = options.kind === 'plugin';
  const tags = plugin ? ['scope:tooling', 'type:plugin'] : ['scope:lib', `type:${options.kind}`];
  const base = {
    build: {
      executor: 'nx:run-commands',
      options: { command: 'rslib build', cwd: '{projectRoot}' },
    },
    test: {
      executor: 'nx:run-commands',
      options: { command: 'rstest run', cwd: '{projectRoot}' },
    },
    lint: {
      executor: 'nx:run-commands',
      options: {
        commands: [
          'oxlint --deny-warnings {projectRoot}',
          'node tools/scripts/run-rslint.ts --quiet {projectRoot}',
          'eslint --max-warnings 0 {projectRoot}',
        ],
        parallel: false,
      },
    },
  };
  const size = {
    executor: 'nx:run-commands',
    options: { command: `node tools/scripts/size-check.ts ${options.name}` },
  };
  const apiReport = `node tools/scripts/api-report.ts ${options.name}`;
  const reportTargets = {
    'api-report': { executor: 'nx:run-commands', options: { command: apiReport } },
    'api-report-write': {
      executor: 'nx:run-commands',
      options: { command: `${apiReport} --write` },
    },
  };
  const distScan = {
    executor: 'nx:run-commands',
    options: { command: `node packages/cli/scripts/dist-scan-gate.ts ${options.name}` },
  };
  return toJson({
    name: options.name,
    $schema: '../../node_modules/nx/schemas/project-schema.json',
    projectType: 'library',
    sourceRoot: `packages/${options.name}/src`,
    tags,
    targets: { ...base, ...(plugin ? {} : { size }), ...reportTargets, 'dist-scan': distScan },
  });
}

function tsconfigLib(options: PackageOptions): string {
  return toJson({
    extends: '../../tsconfig.base.json',
    compilerOptions: {
      rootDir: 'src',
      outDir: 'out-tsc/lib',
      tsBuildInfoFile: 'out-tsc/lib/tsconfig.lib.tsbuildinfo',
      ...(options.kind === 'plugin' ? { types: ['node'] } : {}),
    },
    include: ['src/**/*.ts'],
  });
}

const TSCONFIG = toJson({
  files: [],
  include: [],
  references: [{ path: './tsconfig.lib.json' }, { path: './tsconfig.spec.json' }],
});

const TSCONFIG_SPEC = toJson({
  extends: '../../tsconfig.base.json',
  compilerOptions: {
    rootDir: '.',
    outDir: 'out-tsc/spec',
    tsBuildInfoFile: 'out-tsc/spec/tsconfig.spec.tsbuildinfo',
    types: ['node'],
    isolatedDeclarations: false,
    rewriteRelativeImportExtensions: false,
  },
  include: ['test/**/*.ts', 'rslib.config.ts', 'rstest.config.ts'],
  references: [{ path: './tsconfig.lib.json' }],
});

const RSLIB_CONFIG = `import { readFileSync } from 'node:fs';
import { defineConfig } from '@rslib/core';

// The build lowers \`using\` into a helper that names \`_SuppressedError\` without declaring it; this
// definition supplies the name, with a fallback for a runtime that has no \`SuppressedError\`.
const loweredUsing = new URL('../../tools/rslib/lowered-using.json', import.meta.url);
const define = JSON.parse(readFileSync(loweredUsing, 'utf8')) as Record<string, string>;

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: { entry: { index: ['./src/**/*.ts'] }, tsconfigPath: './tsconfig.lib.json', define },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
`;

const RSTEST_CONFIG = `import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
`;

function indexSource(options: PackageOptions): string {
  return `// Public entry of ${npmName(options)}. Named re-exports only (no wildcard re-exports).\nexport {};\n`;
}

function readme(options: PackageOptions): string {
  const npm = npmName(options);
  const cell = `\`${npm}\``;
  return `# ${npm}

${options.description}

Status: skeleton — no public API yet.

## Entry points

| ${'Import path'.padEnd(cell.length)} | Contents |
| ${'-'.repeat(cell.length)} | -------- |
| ${cell} | (empty)  |
`;
}

/** Renders the standard file set of a package; paths are repo-relative (`packages/<name>/...`). */
export function renderPackage(options: PackageOptions): readonly RenderedFile[] {
  const dir = `packages/${options.name}`;
  const files: readonly (readonly [string, string])[] = [
    ['package.json', manifest(options)],
    ['project.json', project(options)],
    ['tsconfig.json', TSCONFIG],
    ['tsconfig.lib.json', tsconfigLib(options)],
    ['tsconfig.spec.json', TSCONFIG_SPEC],
    ['rslib.config.ts', RSLIB_CONFIG],
    ['rstest.config.ts', RSTEST_CONFIG],
    ['src/index.ts', indexSource(options)],
    ['README.md', readme(options)],
  ];
  return files.map(([file, content]) => ({ path: `${dir}/${file}`, content }));
}

const VALUE_FLAGS: ReadonlySet<string> = new Set(['--name', '--kind', '--peer', '--description']);

interface RawFlags {
  readonly values: ReadonlyMap<string, string>;
  readonly dryRun: boolean;
}

/** Splits the arguments into flag values; throws `UsageError` on unknown flags or missing values. */
function readFlags(args: readonly string[]): RawFlags {
  const values = new Map<string, string>();
  let dryRun = false;
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (flag === undefined || !VALUE_FLAGS.has(flag)) {
      throw new UsageError(`unknown argument ${String(flag)}`);
    }
    index += 1;
    const value = args[index];
    if (value === undefined) {
      throw new UsageError(`missing value for ${flag}`);
    }
    values.set(flag, value);
  }
  return { values, dryRun };
}

function parsePeers(peerText: string): readonly string[] {
  const peers = peerText === '' ? [] : [...new Set(peerText.split(','))];
  for (const peer of peers) {
    if (!NAME_PATTERN.test(peer)) {
      throw new UsageError(`invalid peer name ${peer}`);
    }
  }
  return peers;
}

/** Parses CLI arguments; throws `UsageError` on invalid input. */
export function parseArgs(args: readonly string[]): PackageOptions & { readonly dryRun: boolean } {
  const { values, dryRun } = readFlags(args);
  const name = values.get('--name');
  const kind = values.get('--kind');
  if (name === undefined || !NAME_PATTERN.test(name)) {
    throw new UsageError('--name is required and must match /^[a-z][a-z0-9-]*$/');
  }
  if (kind === undefined || !isKind(kind)) {
    throw new UsageError('--kind must be one of core|package|plugin');
  }
  const peers = parsePeers(values.get('--peer') ?? '');
  const options = { name, kind, peers, description: '', dryRun };
  const description = values.get('--description');
  return { ...options, description: description ?? `TODO: describe ${npmName(options)}.` };
}

function referencePath(reference: unknown): string | undefined {
  if (typeof reference !== 'object' || reference === null) {
    return undefined;
  }
  const value: unknown = Object.fromEntries(Object.entries(reference))['path'];
  return typeof value === 'string' ? value : undefined;
}

/** Adds `./packages/<name>` to the root tsconfig references (sorted, unique). */
export function addRootReference(tsconfigText: string, name: string): string {
  const parsed: unknown = JSON.parse(tsconfigText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('root tsconfig.json must be a JSON object');
  }
  const root: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(parsed));
  const existing: unknown = root['references'];
  const paths = new Set<string>();
  for (const reference of Array.isArray(existing) ? (existing as readonly unknown[]) : []) {
    const value = referencePath(reference);
    if (value !== undefined) paths.add(value);
  }
  paths.add(`./packages/${name}`);
  const references = [...paths].sort().map((entry) => ({ path: entry }));
  return toJson({ ...root, references });
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  try {
    return Promise.resolve(execute(args, cwd));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      return Promise.resolve(2);
    }
    throw error;
  }
}

function execute(args: readonly string[], cwd: string): number {
  const parsed = parseArgs(args);
  const target = path.join(cwd, 'packages', parsed.name);
  if (existsSync(target)) {
    console.error(`packages/${parsed.name} already exists`);
    return 1;
  }
  for (const peer of parsed.peers) {
    if (!existsSync(path.join(cwd, 'packages', peer, 'package.json'))) {
      throw new UsageError(`unknown peer ${peer}`);
    }
  }
  const files = renderPackage(parsed);
  if (parsed.dryRun) {
    for (const file of files) console.log(file.path);
    return 0;
  }
  for (const file of files) {
    const full = path.join(cwd, file.path);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, file.content);
  }
  const rootConfig = path.join(cwd, 'tsconfig.json');
  writeFileSync(rootConfig, addRootReference(readFileSync(rootConfig, 'utf8'), parsed.name));
  console.log(`created packages/${parsed.name}`);
  console.log('run: pnpm install && pnpm nx sync');
  return 0;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
