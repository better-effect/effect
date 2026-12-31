import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { run as runOp } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../../../packages/tools/global-changes/src/index.ts';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const GATE_SCRIPT = path.join(REPOSITORY, 'packages/tools/global-changes/src/main.ts');
const PACKAGES_ARGS: readonly string[] = ['--packages', 'packages'];
const SOURCE = '@better-effect/source';
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';
const CLEAN = 'export const clean = 1;\n';
const LEAK = 'globalThis.leakedByBuild = true;\nexport {};\n';

type ExportMap = Readonly<Record<string, unknown>>;

const REFUSED_MAPS: readonly (readonly [map: ExportMap, message: string])[] = [
  [{ './features/*': './dist/features/*.js' }, 'alpha: export "./features/*" is a pattern'],
  [{ '.': { types: './dist/index.d.ts' } }, 'alpha: export "." has no JavaScript target'],
  [{ '.': { [SOURCE]: './src/index.ts' } }, 'alpha: export "." has no JavaScript target'],
  [{ '.': ['./dist/index.js'] }, 'alpha: export "." has no JavaScript target'],
  [{ '.': 'dist/index.js' }, 'alpha: export "." has no JavaScript target'],
  [
    { '.': { 'module-sync': './dist/sync.js', default: './dist/index.js' } },
    'alpha: export "." has the unsupported condition "module-sync"',
  ],
  [
    { '.': { browser: './dist/web.js', default: './dist/index.js' } },
    'alpha: export "." has the unsupported condition "browser"',
  ],
  [
    { '.': { node: { import: './dist/index.js' } } },
    'alpha: export "." condition "node" does not name a file',
  ],
  [{ import: './dist/index.js' }, 'alpha: export "import" is not a subpath'],
  [
    { '.': './dist/index.js#main' },
    'alpha: export "." target "./dist/index.js#main" is not a plain relative path',
  ],
  [
    { '.': './dist/a%2Fb.js' },
    'alpha: export "." target "./dist/a%2Fb.js" is not a plain relative path',
  ],
  [
    { '.': { default: './dist/../src/index.js' } },
    'alpha: export "." target "./dist/../src/index.js" is not a plain relative path',
  ],
  [
    { '.': './node_modules/host/index.js' },
    'alpha: export "." target "./node_modules/host/index.js" is not a plain relative path',
  ],
];

const PUBLISHED_TARGETS: readonly ExportMap[] = [
  { default: './dist/first.js', import: './dist/later.js' },
  { node: './dist/first.js', import: './dist/later.js' },
  {
    require: './dist/later.js',
    development: { default: './dist/later.js' },
    types: './dist/index.d.ts',
    default: './dist/first.js',
  },
];

const QUERIED = './dist/index.js?variant=published.js';
const QUERIED_JSON = './dist/index.js?variant=published.json';

type UnplainTarget = readonly [ExportMap, Readonly<Record<string, string>>, string, string];

const RESERVED_FOLDERS = ['NODE_MODULES', 'Node_Modules', 'node_modules'].map(
  (folder): UnplainTarget => [
    { '.': './dist/index.js', './module': `./dist/${folder}/module.js` },
    { 'dist/index.js': CLEAN, [`dist/${folder}/module.js`]: CLEAN },
    './module',
    `./dist/${folder}/module.js`,
  ],
);

const UNPLAIN_TARGETS: readonly UnplainTarget[] = [
  [{ '.': QUERIED }, { 'dist/index.js': LEAK, [QUERIED.slice(2)]: CLEAN }, '.', QUERIED],
  [
    { '.': './dist/clean.js', './variant': QUERIED_JSON },
    { 'dist/clean.js': CLEAN, 'dist/index.js': LEAK },
    './variant',
    QUERIED_JSON,
  ],
  ...RESERVED_FOLDERS,
];

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

let out: string[] = [];
let err: string[] = [];

beforeEach(() => {
  out = [];
  err = [];
  rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    out.push(parts.join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    err.push(parts.join(' '));
  });
});

afterEach(() => {
  rs.restoreAllMocks();
  removeFixtureRoots();
});

async function gate(root: string, args: readonly string[] = []): Promise<Run> {
  const code = assertOk(await runOp(main([...PACKAGES_ARGS, ...args], root)));
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function publishing(map: ExportMap, files: Readonly<Record<string, string>>): FixturePackage {
  return { files, manifest: { type: 'module', publishConfig: { exports: map } } };
}

function built(output: string, source = CLEAN): FixturePackage {
  return { files: { 'src/index.ts': source, 'dist/index.js': output } };
}

const finding = (file: string): string => `packages/alpha/${file}: added globalThis.leakedByBuild`;

function record(value: unknown): Readonly<Record<string, unknown>> {
  assert(
    typeof value === 'object' && value !== null && !Array.isArray(value),
    `not an object: ${JSON.stringify(value)}`,
  );
  return Object.fromEntries(Object.entries(value));
}

const readText = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');
const readJSON = (file: string): Readonly<Record<string, unknown>> =>
  record(JSON.parse(readText(file)));

function targetList(command: string): readonly string[] {
  return / -t (\S+)/.exec(command)?.[1]?.split(',') ?? [];
}

describe('[check-built-globals][PC-056] importing a built entry changes no global', () => {
  it('[BG-01] clean built entries pass (valid)', async () => {
    const root = createFixtureRoot({ alpha: built(CLEAN), beta: built(CLEAN) });

    expect(await gate(root)).toEqual({
      code: 0,
      out: 'built-globals: entries checked: 2, no global changed',
      err: '',
    });
  });

  it('[BG-02] a change made only by the built file is reported (invalid)', async () => {
    const patched = `${LEAK}Array.prototype.at = () => undefined;\n`;
    const root = createFixtureRoot({ alpha: built(patched), beta: built(CLEAN) });

    expect(await gate(root)).toEqual({
      code: 1,
      out: '',
      err: [
        finding('dist/index.js'),
        'packages/alpha/dist/index.js: changed Array.prototype.at',
        CLOSING,
      ].join('\n'),
    });
  });

  it('[BG-03] the published map decides what is probed (valid and invalid)', async () => {
    const root = createFixtureRoot({
      alpha: {
        exports: {
          '.': './src/index.ts',
          './extra': './src/extra.ts',
          './local': './src/local.ts',
        },
        publishExports: ['.', './extra'],
        files: { 'dist/index.js': CLEAN, 'dist/extra.js': LEAK, 'dist/local.js': LEAK },
      },
    });

    expect(await gate(root)).toEqual({
      code: 1,
      out: '',
      err: [finding('dist/extra.js'), CLOSING].join('\n'),
    });
  });

  it('[BG-04] a package without a published map is read without the source condition (invalid)', async () => {
    const root = createFixtureRoot({
      alpha: {
        files: { 'src/index.ts': CLEAN, 'dist/index.js': LEAK },
        manifest: {
          private: true,
          type: 'module',
          exports: { '.': { [SOURCE]: './src/index.ts', import: './dist/index.js' } },
        },
      },
    });

    expect(await gate(root)).toMatchObject({
      code: 1,
      err: [finding('dist/index.js'), CLOSING].join('\n'),
    });
  });

  it('[BG-05] the probe runs without the source condition and inherited Node options (invalid)', async () => {
    const root = createFixtureRoot({
      alpha: {
        files: { 'dist/index.js': "import '#variant';\n", 'source.js': CLEAN, 'built.js': LEAK },
        manifest: {
          type: 'module',
          imports: { '#variant': { [SOURCE]: './source.js', default: './built.js' } },
          publishConfig: { exports: { '.': './dist/index.js' } },
        },
      },
    });

    expect(await gate(root)).toMatchObject({
      code: 1,
      err: [finding('dist/index.js'), CLOSING].join('\n'),
    });
    const child = spawnSync(process.execPath, [GATE_SCRIPT, ...PACKAGES_ARGS], {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: `--conditions=${SOURCE}` },
      encoding: 'utf8',
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain(finding('dist/index.js'));
  });

  it('[BG-06] data exports are not entries (valid)', async () => {
    const root = createFixtureRoot({
      alpha: publishing(
        {
          '.': {
            types: './dist/index.d.ts',
            import: './dist/index.js',
            default: './dist/index.js',
          },
          './presets/*.json': './presets/*.json',
          './package.json': './package.json',
        },
        { 'dist/index.js': CLEAN },
      ),
    });

    expect(await gate(root)).toMatchObject({
      code: 0,
      out: 'built-globals: entries checked: 1, no global changed',
    });
  });

  it('[BG-07] a missing build is reported for every file before anything is probed (exceptional)', async () => {
    const unbuilt: FixturePackage = { files: { 'src/index.ts': CLEAN } };
    const root = createFixtureRoot({ alpha: unbuilt, beta: unbuilt, gamma: built(LEAK) });

    const result = await gate(root);

    expect(result).toMatchObject({ code: 2, out: '' });
    expect(result.err).toContain('packages/alpha/dist/index.js not found; run the build first');
    expect(result.err).toContain('packages/beta/dist/index.js not found; run the build first');
    expect(result.err).not.toContain('leakedByBuild');
  });

  it('[BG-08] an entry that cannot be imported is an error (exceptional)', async () => {
    const root = createFixtureRoot({
      alpha: built("throw new Error('fixture refuses to load');\n"),
    });

    const result = await gate(root);

    expect(result.code).toBe(2);
    expect(result.err).toContain('cannot probe');
    expect(result.err).toContain('fixture refuses to load');
  });

  for (const [map, message] of REFUSED_MAPS) {
    it(`[BG-09] a published map the probe cannot follow is refused: ${JSON.stringify(map)} (exceptional)`, async () => {
      const root = createFixtureRoot({
        alpha: publishing(map, {
          'dist/index.js': CLEAN,
          'dist/sync.js': CLEAN,
          'dist/web.js': CLEAN,
          'src/index.js': CLEAN,
          'node_modules/host/index.js': CLEAN,
        }),
      });

      const result = await gate(root);

      expect(result.code).toBe(2);
      expect(result.err).toContain(message);
    });
  }

  it('[BG-10] nothing to probe is an error (exceptional)', async () => {
    const empty = createFixtureRoot({});
    mkdirSync(path.join(empty, 'packages'));

    const first = await gate(empty);

    expect(first.code).toBe(2);
    expect(first.err).toContain('no published entry under packages');
    err = [];
    const second = await gate(createFixtureRoot({}));
    expect(second.code).toBe(2);
    expect(second.err).toContain('packages');
  });

  it('[BG-11] the gate takes only the packages folder (invalid)', async () => {
    const result = await gate(createFixtureRoot({ alpha: built(LEAK) }), ['--all']);

    expect(result).toMatchObject({ code: 2, out: '' });
    expect(result.err).toContain(
      'usage: check-built-globals.ts --packages <folder of the packages>',
    );
    expect(result.err).not.toContain('leakedByBuild');
    const bare = assertOk(await runOp(main([], createFixtureRoot({ alpha: built(LEAK) }))));
    expect(bare).toBe(2);
  });

  it('[BG-12] the repository runs the gate (valid)', () => {
    const target = record(record(readJSON('tools/project.json')['targets'])['built-globals']);
    const check = String(record(readJSON('package.json')['scripts'])['check']);
    const gates = readText('.github/workflows/ci.yml')
      .split('\n')
      .find((line) => line.trim().startsWith('run: pnpm nx run-many -t format-check'));
    const oldPreflight = readText('ai-sdlc/repository/setup/build.md')
      .split('\n')
      .filter((line) => line.includes('pnpm nx run-many -t typecheck'));

    expect(target).toMatchObject({
      cache: false,
      dependsOn: [{ projects: ['packages/*'], target: 'build' }],
    });
    expect(targetList(check)).toContain('built-globals');
    expect(targetList(gates ?? '')).toContain('built-globals');
    expect(oldPreflight).toEqual([]);
  });

  for (const target of PUBLISHED_TARGETS) {
    it(`[BG-13] the published target is the one Node picks: ${JSON.stringify(target)} (invalid)`, async () => {
      const root = createFixtureRoot({
        alpha: publishing({ '.': target }, { 'dist/first.js': LEAK, 'dist/later.js': LEAK }),
      });

      expect(await gate(root)).toEqual({
        code: 1,
        out: '',
        err: [finding('dist/first.js'), CLOSING].join('\n'),
      });
    });
  }

  for (const [map, files, subpath, to] of UNPLAIN_TARGETS) {
    it(`[BG-14] a target Node would not read as a plain file is refused: ${JSON.stringify(map)} (exceptional)`, async () => {
      const root = createFixtureRoot({ alpha: publishing(map, files) });

      expect(await gate(root)).toEqual({
        code: 2,
        out: '',
        err: `alpha: export "${subpath}" target "${to}" is not a plain relative path`,
      });
    });
  }

  it('[BG-15] the published maps of this repository are accepted (valid)', async () => {
    const folders = readdirSync(path.join(REPOSITORY, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => existsSync(path.join(REPOSITORY, 'packages', entry.name, 'package.json')))
      .map((entry) => entry.name);
    let entries = 0;
    const packages = folders.map((folder): [string, FixturePackage] => {
      const manifest = readJSON(`packages/${folder}/package.json`);
      const published = record(manifest['publishConfig'] ?? {})['exports'];
      const map = record(published ?? manifest['exports']);
      const files: Record<string, string> = {};
      for (const [subpath, value] of Object.entries(map)) {
        const target = typeof value === 'string' ? value : String(record(value)['import']);
        if (subpath === './package.json' || target.endsWith('.json')) continue;
        entries += 1;
        files[target.slice(2)] = CLEAN;
      }
      return [folder, publishing(map, files)];
    });

    const result = await gate(createFixtureRoot(Object.fromEntries(packages)));

    expect(entries).toBeGreaterThanOrEqual(folders.length);
    expect(result).toEqual({
      code: 0,
      out: `built-globals: entries checked: ${String(entries)}, no global changed`,
      err: '',
    });
  });
});
