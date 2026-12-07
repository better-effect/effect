import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { err, NamedError, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { parseJson, readText } from './airlocks/script-io.ts';
import { ScriptIoError } from './script-io-error.ts';
import {
  RSLIB_CONFIG,
  RSTEST_CONFIG,
  toJson,
  TSCONFIG,
  TSCONFIG_SPEC,
} from './new-package-templates.ts';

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

export class UsageError extends NamedError('UsageError')<{ readonly message: string }> {}

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const ROOT_CONFIG_FILE = 'tsconfig.json';

const SCAFFOLD_VERSION = '0.1.0-alpha.0';
const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const KINDS: readonly string[] = ['core', 'package', 'plugin'];

function isKind(value: string): value is PackageKind {
  return KINDS.includes(value);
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
          'node --conditions=@better-effect/source tools/scripts/run-rslint.ts --max-warnings 0 {projectRoot}',
          'eslint --max-warnings 0 {projectRoot}',
        ],
        parallel: false,
      },
    },
  };
  const size = {
    executor: 'nx:run-commands',
    options: {
      command: `node --conditions=@better-effect/source tools/scripts/size-check.ts ${options.name}`,
    },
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
    implicitDependencies: ['!tools'],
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

const usageError = (message: string): Err<UsageError> => err(new UsageError({ message }));

function readFlags(args: readonly string[]): Result<RawFlags, UsageError> {
  const values = new Map<string, string>();
  let dryRun = false;
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (flag === undefined || !VALUE_FLAGS.has(flag)) {
      return usageError(`unknown argument ${String(flag)}`);
    }
    index += 1;
    const value = args[index];
    if (value === undefined) {
      return usageError(`missing value for ${flag}`);
    }
    values.set(flag, value);
  }
  return ok({ values, dryRun });
}

function parsePeers(peerText: string): Result<readonly string[], UsageError> {
  const peers = peerText === '' ? [] : [...new Set(peerText.split(','))];
  const invalid = peers.find((peer) => !NAME_PATTERN.test(peer));
  return invalid === undefined ? ok(peers) : usageError(`invalid peer name ${invalid}`);
}

export type ParsedArgs = PackageOptions & { readonly dryRun: boolean };

export function parseArgs(args: readonly string[]): Result<ParsedArgs, UsageError> {
  const flags = readFlags(args);
  if (flags.kind !== 'ok') return flags;
  const { values, dryRun } = flags.value;
  const name = values.get('--name');
  const kind = values.get('--kind');
  if (name === undefined || !NAME_PATTERN.test(name)) {
    return usageError('--name is required and must match /^[a-z][a-z0-9-]*$/');
  }
  if (kind === undefined || !isKind(kind)) {
    return usageError('--kind must be one of core|package|plugin');
  }
  const peers = parsePeers(values.get('--peer') ?? '');
  if (peers.kind !== 'ok') return peers;
  const options = { name, kind, peers: peers.value, description: '', dryRun };
  const description = values.get('--description');
  return ok({ ...options, description: description ?? `TODO: describe ${npmName(options)}.` });
}

function referencePath(reference: unknown): string | undefined {
  if (typeof reference !== 'object' || reference === null) {
    return undefined;
  }
  const value: unknown = Object.fromEntries(Object.entries(reference))['path'];
  return typeof value === 'string' ? value : undefined;
}

export async function addRootReference(
  tsconfigText: string,
  name: string,
): Promise<Result<string, ScriptIoError>> {
  const parsed = await parseJson(tsconfigText, ROOT_CONFIG_FILE);
  if (parsed.kind !== 'ok') return parsed;
  if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
    return err(new ScriptIoError({ message: 'root tsconfig.json must be a JSON object' }));
  }
  const root: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(parsed.value));
  const existing: unknown = root['references'];
  const paths = new Set<string>();
  const listed: readonly unknown[] = Array.isArray(existing) ? existing : [];
  for (const reference of listed) {
    const value = referencePath(reference);
    if (value !== undefined) paths.add(value);
  }
  paths.add(`./packages/${name}`);
  const references = [...paths].sort().map((entry) => ({ path: entry }));
  return ok(toJson({ ...root, references }));
}

type ScaffoldFailure = UsageError | ScriptIoError;

function writePackage(cwd: string, files: readonly RenderedFile[]): void {
  for (const file of files) {
    const full = path.join(cwd, file.path);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, file.content);
  }
}

async function updateRootConfig(cwd: string, name: string): Promise<Result<void, ScriptIoError>> {
  const rootConfig = path.join(cwd, ROOT_CONFIG_FILE);
  const text = await readText(rootConfig, ROOT_CONFIG_FILE);
  if (text.kind !== 'ok') return text;
  const updated = await addRootReference(text.value, name);
  if (updated.kind !== 'ok') return updated;
  writeFileSync(rootConfig, updated.value);
  return ok(undefined);
}

async function execute(
  args: readonly string[],
  cwd: string,
): Promise<Result<number, ScaffoldFailure>> {
  const parsed = parseArgs(args);
  if (parsed.kind !== 'ok') return parsed;
  const options = parsed.value;
  if (existsSync(path.join(cwd, 'packages', options.name))) {
    console.error(`packages/${options.name} already exists`);
    return ok(EXIT_FAILED);
  }
  const unknownPeer = options.peers.find(
    (peer) => !existsSync(path.join(cwd, 'packages', peer, 'package.json')),
  );
  if (unknownPeer !== undefined) return usageError(`unknown peer ${unknownPeer}`);
  const files = renderPackage(options);
  if (options.dryRun) {
    for (const file of files) console.log(file.path);
    return ok(EXIT_OK);
  }
  writePackage(cwd, files);
  const updated = await updateRootConfig(cwd, options.name);
  if (updated.kind !== 'ok') return updated;
  console.log(`created packages/${options.name}`);
  console.log('run: pnpm install && pnpm nx sync');
  return ok(EXIT_OK);
}

const program = (args: readonly string[], cwd: string): Op<number, ScaffoldFailure> =>
  op<{ errors: ScaffoldFailure }>('new-package')(async (ctx) => {
    const result = await execute(args, cwd);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Result<number, ScaffoldFailure>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return outcome.kind === 'failure' && outcome.error.name === 'UsageError'
    ? EXIT_USAGE
    : EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
