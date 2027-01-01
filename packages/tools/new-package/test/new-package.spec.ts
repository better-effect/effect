import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import type { PackageOptions, WorkspaceLayout } from '../src/index.ts';
import { main, parseArgs, renderPackage } from '../src/index.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

type FlagPair = readonly [flag: string, value: string];

interface RunResult {
  readonly code: number;
  readonly text: string;
}

const SOURCE_CONDITION = '--conditions=@better-effect/source';
const SCRIPT = path.resolve(import.meta.dirname, '../src/main.ts');
const FIXTURE = path.resolve(import.meta.dirname, 'fixtures/rendered-packages.json');
const SCHEMA_MANIFEST = '@better-effect/schema/package.json';
const VERSION_FIELD = /"version": "[^"]*"/u;
const ROOT_TSCONFIG = JSON.stringify({ references: [{ path: './tools' }] }, null, 2);
const LAYOUT: WorkspaceLayout = {
  packagesFolder: 'packages',
  sizeCheckScript: 'tools/scripts/size-check.ts',
  apiReportScript: 'tools/scripts/api-report.ts',
  distScanScript: 'packages/cli/scripts/dist-scan-gate.ts',
  loweredUsingFile: 'tools/rslib/lowered-using.json',
};
const LAYOUT_PAIRS: readonly FlagPair[] = [
  ['--packages', LAYOUT.packagesFolder],
  ['--size-check', LAYOUT.sizeCheckScript],
  ['--api-report', LAYOUT.apiReportScript],
  ['--dist-scan', LAYOUT.distScanScript],
  ['--lowered-using', LAYOUT.loweredUsingFile],
];
const LAYOUT_ARGS: readonly string[] = LAYOUT_PAIRS.flat();
const RECORDED: readonly Omit<PackageOptions, 'layout'>[] = [
  { name: 'core', kind: 'core', peers: [], description: 'Core package.' },
  { name: 'demo', kind: 'package', peers: ['core'], description: 'Demo package.' },
  { name: 'sample-plugin', kind: 'plugin', peers: [], description: 'Sample plugin.' },
  {
    name: 'kit',
    kind: 'kit',
    peers: ['core', 'schedule'],
    description: 'One subpath per package.',
  },
];
const tempDirs: string[] = [];
const capture = useConsoleCapture();

function options(overrides: Partial<PackageOptions> = {}): PackageOptions {
  return {
    name: 'core',
    kind: 'core',
    peers: [],
    description: 'Core package.',
    layout: LAYOUT,
    ...overrides,
  };
}

function parseObject(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return unreachable('expected a JSON object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

function child(value: unknown, key: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return unreachable(`expected an object before "${key}"`);
  }
  const next: unknown = Object.fromEntries(Object.entries(value))[key];
  return typeof next === 'object' && next !== null && !Array.isArray(next)
    ? Object.fromEntries(Object.entries(next))
    : {};
}

const distScanTarget = (folder: string): unknown => ({
  executor: 'nx:run-commands',
  options: { command: `node packages/cli/scripts/dist-scan-gate.ts ${folder}` },
});

function expectReportTargets(targets: ReturnType<typeof child>, folder: string): void {
  const command = `node --conditions=@better-effect/source tools/scripts/api-report.ts ${folder}`;
  expect(child(targets, 'api-report')).toStrictEqual({
    executor: 'nx:run-commands',
    options: { command },
  });
  expect(child(targets, 'api-report-write')).toStrictEqual({
    executor: 'nx:run-commands',
    options: { command: `${command} --write` },
  });
}

const KIT_PEERS: readonly string[] = [
  'cache',
  'core',
  'schedule',
  'schema',
  'sync',
  'test',
  'wire',
];

function render(overrides: Partial<PackageOptions> = {}): ReadonlyMap<string, string> {
  const name = overrides.name ?? 'core';
  const prefix = `packages/${name}/`;
  return new Map(
    renderPackage(options(overrides)).map((file) => [file.path.slice(prefix.length), file.content]),
  );
}

function renderKit(): ReadonlyMap<string, string> {
  return render({
    name: 'kit',
    kind: 'kit',
    peers: KIT_PEERS,
    description: 'One subpath per package.',
  });
}

function fileText(files: ReadonlyMap<string, string>, name: string): string {
  const text = files.get(name);
  if (text === undefined) {
    return unreachable(`missing rendered file ${name}`);
  }
  return text;
}

function json(files: ReadonlyMap<string, string>, name: string): Readonly<Record<string, unknown>> {
  return parseObject(fileText(files, name));
}

function makeWorkspace(): string {
  const tmp = mkdtempSync(path.join(tmpdir(), 'newpkg-'));
  tempDirs.push(tmp);
  writeFileSync(path.join(tmp, 'tsconfig.json'), ROOT_TSCONFIG);
  return tmp;
}

function addExistingPackage(tmp: string, name: string): void {
  const dir = path.join(tmp, 'packages', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), `{ "name": "@better-effect/${name}" }\n`);
}

function snapshot(dir: string): readonly string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name);
      return `${path.relative(dir, full)}:${readFileSync(full, 'utf8')}`;
    })
    .toSorted();
}

async function runWith(tmp: string, args: readonly string[]): Promise<RunResult> {
  capture.lines.splice(0);
  const code = await main(args, tmp);
  return { code, text: capture.lines.splice(0).join('\n') };
}

const run = async (tmp: string, args: readonly string[]): Promise<RunResult> =>
  runWith(tmp, [...LAYOUT_ARGS, ...args]);

function badLayouts(flag: string): readonly (readonly [string, readonly string[]])[] {
  const others = LAYOUT_PAIRS.filter(([name]) => name !== flag);
  const own = LAYOUT_PAIRS.filter(([name]) => name === flag);
  return [
    [`${flag} is missing`, others.flat()],
    [`${flag} is empty`, [...others.flat(), flag, '']],
    [`${flag} is repeated`, [...LAYOUT_ARGS, ...own.flat()]],
  ];
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('new-package', () => {
  it('[NP-01] a core-kind package is rendered with the standard file set', () => {
    const rendered = renderPackage(options());
    const expected = [
      'package.json',
      'project.json',
      'tsconfig.json',
      'tsconfig.lib.json',
      'tsconfig.dts.json',
      'tsconfig.spec.json',
      'rslib.config.ts',
      'rstest.config.ts',
      'src/index.ts',
      'README.md',
    ].map((file) => `packages/core/${file}`);
    expect(rendered.map((file) => file.path).toSorted()).toStrictEqual([...expected].toSorted());
  });

  it('[NP-30] each kind of new package builds its declarations with a config that has no build info file', () => {
    const rendered = [
      ['core', render()],
      ['package', render({ name: 'demo', kind: 'package' })],
      ['plugin', render({ name: '@better-effect/lint', kind: 'plugin' })],
      ['kit', renderKit()],
    ] as const;
    for (const [kind, files] of rendered) {
      expect(files.has('tsconfig.dts.json'), kind).toBe(true);
      expect(json(files, 'tsconfig.dts.json'), kind).toStrictEqual({
        extends: './tsconfig.lib.json',
        compilerOptions: { composite: false, tsBuildInfoFile: null, customConditions: [] },
      });
      expect(fileText(files, 'rslib.config.ts'), kind).toContain(
        "tsconfigPath: './tsconfig.dts.json'",
      );
    }
  });

  it('[NP-02] library manifests are ESM, side-effect free and scoped', () => {
    const manifest = json(render(), 'package.json');
    expect(manifest['name']).toBe('@better-effect/core');
    expect(manifest['type']).toBe('module');
    expect(manifest['sideEffects']).toBe(false);
    expect(manifest['files']).toStrictEqual(['dist', 'README.md']);
    expect(child(manifest, 'engines')['node']).toBe('>=24');
    const entry = child(child(manifest, 'exports'), '.');
    expect(Object.keys(entry)).toStrictEqual([
      '@better-effect/source',
      'types',
      'import',
      'default',
    ]);
    expect(Object.values(entry)).toStrictEqual([
      './src/index.ts',
      './dist/index.d.ts',
      './dist/index.js',
      './dist/index.js',
    ]);
    const published = child(child(child(manifest, 'publishConfig'), 'exports'), '.');
    expect(Object.keys(published)).not.toContain('@better-effect/source');
    expect(Object.keys(published)).toStrictEqual(['types', 'import', 'default']);
  });

  it('[NP-03] Nx project carries tags and explicit targets', () => {
    const project = json(render(), 'project.json');
    expect(project['name']).toBe('core');
    expect(project['tags']).toStrictEqual(['scope:lib', 'type:core']);
    const targets = child(project, 'targets');
    expect(Object.keys(targets)).toStrictEqual([
      'build',
      'test',
      'lint',
      'size',
      'api-report',
      'api-report-write',
      'dist-scan',
    ]);
    expectReportTargets(targets, 'core');
    expect(child(targets, 'size')['options']).toStrictEqual({
      command: 'node --conditions=@better-effect/source tools/scripts/size-check.ts core',
    });
    expect(child(targets, 'dist-scan')).toStrictEqual(distScanTarget('core'));
  });

  it('[NP-13] a new package carries no size cap', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      for (const content of files.values()) {
        expect(content).not.toMatch(/limitBytes|size-budgets/);
      }
    }
    const sizeTarget = child(child(json(render(), 'project.json'), 'targets'), 'size');
    expect(Object.keys(child(sizeTarget, 'options'))).toStrictEqual(['command']);
  });

  it('[NP-14] the build targets ES2022', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      const config = fileText(files, 'rslib.config.ts');
      expect(config).toContain("syntax: 'es2022'");
      expect(config).not.toContain('es2023');
    }
  });

  it('[NP-04] peers become peerDependencies and devDependencies', () => {
    const files = render({ name: 'wire', kind: 'package', peers: ['core'] });
    const manifest = json(files, 'package.json');
    expect(manifest['peerDependencies']).toStrictEqual({ '@better-effect/core': 'workspace:^' });
    expect(manifest['devDependencies']).toStrictEqual({ '@better-effect/core': 'workspace:*' });
    expect(json(files, 'project.json')['tags']).toStrictEqual(['scope:lib', 'type:package']);
  });

  it('[NP-05] the plugin kind is unscoped, Node-typed and has no size target', () => {
    const files = render({ name: '@better-effect/lint', kind: 'plugin' });
    expect(json(files, 'package.json')['name']).toBe('@better-effect/lint');
    const project = json(files, 'project.json');
    expect(project['tags']).toStrictEqual(['scope:tooling', 'type:plugin']);
    expect(Object.keys(child(project, 'targets'))).toStrictEqual([
      'build',
      'test',
      'lint',
      'api-report',
      'api-report-write',
      'dist-scan',
    ]);
    expectReportTargets(child(project, 'targets'), '@better-effect/lint');
    expect(child(child(project, 'targets'), 'dist-scan')).toStrictEqual(
      distScanTarget('@better-effect/lint'),
    );
    expect(child(json(files, 'tsconfig.lib.json'), 'compilerOptions')['types']).toStrictEqual([
      'node',
    ]);
  });

  it('[NP-06] the entry point is an empty named-export module', () => {
    const entry = fileText(render(), 'src/index.ts');
    expect(entry).toContain('export {};');
    expect(entry).not.toContain('export *');
  });

  it('[NP-07] spec tsconfig avoids the cross-project rewrite error', () => {
    const spec = json(render(), 'tsconfig.spec.json');
    const compilerOptions = child(spec, 'compilerOptions');
    expect(compilerOptions['rewriteRelativeImportExtensions']).toBe(false);
    expect(compilerOptions['isolatedDeclarations']).toBe(false);
    expect(spec['references']).toStrictEqual([{ path: './tsconfig.lib.json' }]);
  });

  it('[NP-08] running the CLI writes files and registers the root reference', async () => {
    const tmp = makeWorkspace();
    addExistingPackage(tmp, 'core');
    const result = await run(tmp, ['--name', 'schedule', '--kind', 'package', '--peer', 'core']);
    expect(result.code).toBe(0);
    const manifest = parseObject(
      readFileSync(path.join(tmp, 'packages/schedule/package.json'), 'utf8'),
    );
    expect(manifest['name']).toBe('@better-effect/schedule');
    const root = parseObject(readFileSync(path.join(tmp, 'tsconfig.json'), 'utf8'));
    expect(root['references']).toStrictEqual([
      { path: './packages/schedule' },
      { path: './tools' },
    ]);
  });

  it('[NP-09] an existing package directory is never overwritten', async () => {
    const tmp = makeWorkspace();
    addExistingPackage(tmp, 'core');
    const before = snapshot(tmp);
    const result = await run(tmp, ['--name', 'core', '--kind', 'core']);
    expect(result.code).toBe(1);
    expect(result.text).toContain('already exists');
    expect(snapshot(tmp)).toStrictEqual(before);
  });

  it('[NP-10] [regression] invalid arguments retain their domain diagnostics', async () => {
    const tmp = makeWorkspace();
    const invalidName = await run(tmp, ['--name', 'Core', '--kind', 'core']);
    expect(invalidName.code).toBe(2);
    expect(invalidName.text).toContain('--name is required and must match /^[a-z][a-z0-9-]*$/');
    expect((await run(tmp, ['--name', 'demo', '--kind', 'app'])).code).toBe(2);
    const missingName = await run(tmp, ['--kind', 'core']);
    expect(missingName.code).toBe(2);
    expect(missingName.text).toContain('--name is required and must match /^[a-z][a-z0-9-]*$/');
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-11] an unknown peer is a usage error', async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'wire', '--kind', 'package', '--peer', 'nope']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown peer');
  });

  it("[NP-15] an unknown option is a usage error with Node's diagnostic and writes nothing", async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core', '--bogus']);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Unknown option '--bogus'");
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it("[NP-2679-1] an option without its value is a usage error with Node's diagnostic and writes nothing", async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'demo', '--kind']);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Option '--kind <value>' argument missing");
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-2679-2] separate and inline values keep their spaces, equals signs and CRLF', () => {
    const layout: WorkspaceLayout = {
      packagesFolder: 'my packages',
      sizeCheckScript: 'my tools/size=check.ts',
      apiReportScript: 'my tools/api=report.ts',
      distScanScript: 'my tools/dist=scan.ts',
      loweredUsingFile: 'my tools/lowered=using.json',
    };
    const pairs: readonly FlagPair[] = [
      ['--packages', layout.packagesFolder],
      ['--size-check', layout.sizeCheckScript],
      ['--api-report', layout.apiReportScript],
      ['--dist-scan', layout.distScanScript],
      ['--lowered-using', layout.loweredUsingFile],
      ['--name', 'demo'],
      ['--kind', 'package'],
      ['--peer', 'core,schedule'],
      ['--description', ' a = b=c\r\nsecond line '],
    ];
    const expected = ok({
      name: 'demo',
      kind: 'package',
      peers: ['core', 'schedule'],
      description: ' a = b=c\r\nsecond line ',
      layout,
      dryRun: false,
    });
    expect(parseArgs(pairs.flat())).toStrictEqual(expected);
    expect(parseArgs(pairs.map(([flag, value]) => `${flag}=${value}`))).toStrictEqual(expected);
  });

  it('[NP-2679-3] a positional after the terminator is a usage error and writes nothing', async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core', '--', 'extra']);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Unexpected argument 'extra'");
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-2679-4] a description followed by the dry-run flag is refused before any write', async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, [
      '--name',
      'demo',
      '--kind',
      'core',
      '--description',
      '--dry-run',
    ]);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Option '--description' argument is ambiguous");
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-2679-5] the last value of a repeated package option wins', () => {
    const parsed = parseArgs([
      ...LAYOUT_ARGS,
      '--name',
      'first',
      '--name=second',
      '--kind=core',
      '--kind=package',
      '--peer=core',
      '--peer=schedule',
      '--description=First.',
      '--description=Last.',
    ]);
    expect(parsed).toStrictEqual(
      ok({
        name: 'second',
        kind: 'package',
        peers: ['schedule'],
        description: 'Last.',
        layout: LAYOUT,
        dryRun: false,
      }),
    );
  });

  it('[NP-2679-6] the package entry exports false as the dry-run default', async () => {
    const entry: unknown = await import('../src/index.ts');
    expect(entry).toHaveProperty('DEFAULT_DRY_RUN', false);
  });

  it('[NP-2679-7] a layout argument repeated inline prints the usage, writes nothing and exits 2', async () => {
    const tmp = makeWorkspace();
    const before = snapshot(tmp);
    for (const [flag] of LAYOUT_PAIRS) {
      const result = await run(tmp, [`${flag}=other`, '--name', 'demo', '--kind', 'core']);
      expect(result.code, flag).toBe(2);
      expect(result.text, flag).toBe(
        'usage: new-package --packages <folder> --size-check <script> --api-report <script> --dist-scan <script> --lowered-using <file> --name <name> --kind <kind> [--peer <names>] [--description <text>] [--dry-run]',
      );
      expect(snapshot(tmp), flag).toStrictEqual(before);
    }
  });

  it('[NP-2679-8] a trailing bare terminator is accepted', async () => {
    const tmp = makeWorkspace();
    const before = snapshot(tmp);
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core', '--dry-run', '--']);
    expect(result.code).toBe(0);
    expect(result.text).toBe(
      renderPackage(options({ name: 'demo' }))
        .map((file) => file.path)
        .join('\n'),
    );
    expect(snapshot(tmp)).toStrictEqual(before);
  });

  it('[NP-16] a root tsconfig that is not a JSON object fails with a message and exit 1 (exceptional)', async () => {
    const tmp = makeWorkspace();
    writeFileSync(path.join(tmp, 'tsconfig.json'), '[1, 2]');
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core']);
    expect(result.code).toBe(1);
    expect(result.text).toContain('root tsconfig.json must be a JSON object');
    expect(readFileSync(path.join(tmp, 'tsconfig.json'), 'utf8')).toBe('[1, 2]');
  });

  it('[NP-17] a root tsconfig that is not JSON fails with a message and exit 1 (invalid)', async () => {
    const tmp = makeWorkspace();
    writeFileSync(path.join(tmp, 'tsconfig.json'), '{ not json');
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core']);
    expect(result.code).toBe(1);
    expect(result.text).toContain('tsconfig.json is not valid JSON');
    expect(readFileSync(path.join(tmp, 'tsconfig.json'), 'utf8')).toBe('{ not json');
  });

  it('[NP-12] dry run writes nothing', async () => {
    const tmp = makeWorkspace();
    const before = snapshot(tmp);
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core', '--dry-run']);
    expect(result.code).toBe(0);
    for (const file of renderPackage(options({ name: 'demo' }))) {
      expect(result.text).toContain(file.path);
    }
    expect(snapshot(tmp)).toStrictEqual(before);
  });

  it('[NP-18] [regression] the script started as a command with the source condition prints the dry-run paths', () => {
    const tmp = makeWorkspace();
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [SOURCE_CONDITION, SCRIPT, ...LAYOUT_ARGS, '--name', 'demo', '--kind', 'core', '--dry-run'],
      { cwd: tmp, encoding: 'utf8' },
    );
    expect(status, stderr).toBe(0);
    for (const file of renderPackage(options({ name: 'demo' }))) {
      expect(stdout).toContain(file.path);
    }
  });

  it('[NP-19] [regression] the generated lint target runs oxlint and then eslint directly', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      const lint = child(child(json(files, 'project.json'), 'targets'), 'lint');
      expect(child(lint, 'options')['commands']).toStrictEqual([
        'oxlint {projectRoot}',
        'eslint {projectRoot}',
      ]);
    }
  });

  it('[NP-21] a kit package exports one subpath per peer, none for the root, and the published copy has no source condition', () => {
    const files = renderKit();
    const manifest = json(files, 'package.json');
    const exported = child(manifest, 'exports');
    const published = child(child(manifest, 'publishConfig'), 'exports');
    const expectedKeys = [...KIT_PEERS.map((peer) => `./${peer}`), './package.json'].toSorted();
    expect(Object.keys(exported).toSorted()).toStrictEqual(expectedKeys);
    expect(Object.keys(published).toSorted()).toStrictEqual(expectedKeys);
    expect(child(exported, './core')).toStrictEqual({
      '@better-effect/source': './src/core.ts',
      types: './dist/core.d.ts',
      import: './dist/core.js',
      default: './dist/core.js',
    });
    expect(child(published, './core')).toStrictEqual({
      types: './dist/core.d.ts',
      import: './dist/core.js',
      default: './dist/core.js',
    });
  });

  it('[NP-22] [regression] a kit package is private, holds each peer as a dependency and mirrors both zod peer fields', () => {
    const schema: unknown = createRequire(import.meta.url)(SCHEMA_MANIFEST);
    const schemaPeers = child(schema, 'peerDependencies');
    const schemaPeerMeta = child(schema, 'peerDependenciesMeta');
    expect(schemaPeers['zod']).toBeDefined();
    expect(schemaPeerMeta['zod']).toBeDefined();
    const manifest = json(renderKit(), 'package.json');
    expect(manifest['name']).toBe('@better-effect/kit');
    expect(manifest['private']).toBe(true);
    expect(manifest['dependencies']).toStrictEqual(
      Object.fromEntries(KIT_PEERS.map((peer) => [`@better-effect/${peer}`, 'workspace:^'])),
    );
    expect(child(manifest, 'peerDependencies')['zod']).toStrictEqual(schemaPeers['zod']);
    expect(child(manifest, 'peerDependenciesMeta')['zod']).toStrictEqual(schemaPeerMeta['zod']);

    const withoutSchema = json(
      render({
        name: 'kit',
        kind: 'kit',
        peers: KIT_PEERS.filter((peer) => peer !== 'schema'),
      }),
      'package.json',
    );
    expect(Object.keys(child(withoutSchema, 'peerDependencies'))).not.toContain('zod');
    expect(Object.keys(child(withoutSchema, 'peerDependenciesMeta'))).not.toContain('zod');
  });

  it('[NP-23] a kit package carries the kit tags', () => {
    expect(json(renderKit(), 'project.json')['tags']).toStrictEqual(['scope:kit', 'type:kit']);
  });

  it('[NP-24] a kit package has no api-report targets and a size target that builds its packages first', () => {
    const targets = child(json(renderKit(), 'project.json'), 'targets');
    expect(Object.keys(targets)).not.toContain('api-report');
    expect(Object.keys(targets)).not.toContain('api-report-write');
    expect(child(targets, 'size')).toMatchObject({
      executor: 'nx:run-commands',
      options: {
        command: `node ${SOURCE_CONDITION} tools/scripts/size-check.ts kit`,
      },
      dependsOn: ['build', '^build'],
      inputs: ['production', '^production', 'sizeCheckFiles'],
    });
  });

  it('[NP-25] a kit package has an empty export file per subpath and no index file', () => {
    const files = renderKit();
    for (const peer of KIT_PEERS) {
      expect(fileText(files, `src/${peer}.ts`)).toContain('export {};');
      expect(fileText(files, `src/${peer}.ts`)).not.toContain('export *');
    }
    expect(files.has('src/index.ts')).toBe(false);
  });

  it('[NP-26] the kit readme lists every import path', () => {
    const readmeText = fileText(renderKit(), 'README.md');
    for (const peer of KIT_PEERS) {
      expect(readmeText).toContain(`@better-effect/kit/${peer}`);
    }
  });

  it('[NP-27] [regression] a kit without a peer keeps its domain diagnostic and writes nothing', async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'kit', '--kind', 'kit']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('--kind kit needs --peer with the packages to re-export');
    expect(snapshot(tmp)).toStrictEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-28] running the CLI for a kit writes the subpath files and registers the root reference', async () => {
    const tmp = makeWorkspace();
    addExistingPackage(tmp, 'core');
    addExistingPackage(tmp, 'schedule');
    const result = await run(tmp, ['--name', 'kit', '--kind', 'kit', '--peer', 'core,schedule']);
    expect(result.code).toBe(0);
    expect(readFileSync(path.join(tmp, 'packages/kit/src/schedule.ts'), 'utf8')).toContain(
      'export {};',
    );
    const manifest = parseObject(readFileSync(path.join(tmp, 'packages/kit/package.json'), 'utf8'));
    expect(Object.keys(child(manifest, 'exports')).toSorted()).toStrictEqual([
      './core',
      './package.json',
      './schedule',
    ]);
    const root = parseObject(readFileSync(path.join(tmp, 'tsconfig.json'), 'utf8'));
    expect(root['references']).toStrictEqual([{ path: './packages/kit' }, { path: './tools' }]);
  });

  it('[NP-29] the message for an unknown kind lists the kit kind', async () => {
    const result = await run(makeWorkspace(), ['--name', 'demo', '--kind', 'app']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('core|package|plugin|kit');
  });

  it('[NP-20] the generated project opts out of the inferred edge to the tools project', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      expect(json(files, 'project.json')['implicitDependencies']).toStrictEqual(['!tools']);
    }
  });

  it('[NP-31] every kind renders the recorded files', () => {
    const rendered = Object.fromEntries(
      RECORDED.map((recorded) => [
        recorded.kind,
        renderPackage(options(recorded)).map((file) => ({
          path: file.path,
          content: file.content.replace(VERSION_FIELD, '"version": "<version>"'),
        })),
      ]),
    );
    expect(rendered).toStrictEqual(parseObject(readFileSync(FIXTURE, 'utf8')));
  });

  it('[NP-32] a kit with the peer schema repeats the optional zod peer of the schema manifest', () => {
    const schema: unknown = createRequire(import.meta.url)(SCHEMA_MANIFEST);
    const range = child(schema, 'peerDependencies')['zod'];
    expect(range).toStrictEqual(expect.any(String));
    const manifest = json(
      render({ name: 'kit', kind: 'kit', peers: ['core', 'schema'] }),
      'package.json',
    );
    expect(manifest['peerDependencies']).toStrictEqual({ zod: range });
    expect(manifest['peerDependenciesMeta']).toStrictEqual({ zod: { optional: true } });
  });

  it('[NP-33] [regression] a missing, an empty and a repeated layout argument print the usage, write nothing and exit 2', async () => {
    const tmp = makeWorkspace();
    const before = snapshot(tmp);
    const cases = LAYOUT_PAIRS.flatMap(([flag]) => badLayouts(flag));
    expect(cases).not.toHaveLength(0);
    for (const [label, layout] of cases) {
      const result = await runWith(tmp, [...layout, '--name', 'demo', '--kind', 'core']);
      expect(result.code, label).toBe(2);
      for (const [flag] of LAYOUT_PAIRS) expect(result.text, label).toContain(flag);
      expect(snapshot(tmp), label).toStrictEqual(before);
    }
  });
});
