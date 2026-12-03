/*
@tools @PC-056 @EA-14
Feature: conformance PC-056: importing a built entry changes no global
  As a maintainer
  I want every built entry that a package publishes imported the way a user imports it
  So that a change that only the build introduces fails CI by name

  Background:
    Given "the gate" is main(args, root) of tools/scripts/check-built-globals.ts
    And a "fixture root" is a temporary folder with packages whose dist files the spec writes itself
    And a file "leaks" when it sets globalThis.leakedByBuild, and is "clean" when it only exports a constant
    And "the finding line" of a file is "packages/<package>/<file>: added globalThis.leakedByBuild"
    And "the closing line" is "built-globals: importing a built entry must change no global (G8 PC-056)"

  Scenario: [BG-01] clean built entries pass (valid)
    Given two packages "alpha" and "beta" with clean built entries
    When the gate runs
    Then it returns 0 and standard output is "built-globals: entries checked: 2, no global changed"
    And standard error is empty

  Scenario: [BG-02] a change made only by the built file is reported (invalid)
    Given "alpha" whose dist/index.js leaks and replaces Array.prototype.at while its src/index.ts is clean
    And a clean "beta"
    When the gate runs
    Then it returns 1, standard output is empty and standard error is, line for line,
      the finding line of dist/index.js of "alpha", "packages/alpha/dist/index.js: changed Array.prototype.at"
      and the closing line

  Scenario: [BG-03] the published map decides what is probed (valid and invalid)
    Given "alpha" whose "exports" lists ".", "./extra" and "./local" and whose "publishConfig.exports" lists "." and "./extra"
    And dist/extra.js and dist/local.js leak
    When the gate runs
    Then it returns 1 and the only finding is that of dist/extra.js

  Scenario: [BG-04] a package without a published map is read from "exports" without the source condition (invalid)
    Given a private "alpha" whose exports "." has the source condition on a clean src/index.ts and "import" on a leaking dist/index.js
    When the gate runs
    Then it returns 1 with the finding line of dist/index.js

  Scenario: [BG-05] the probe runs without the source condition and without inherited Node options (invalid)
    Given "alpha" whose built entry imports "#variant", which is a clean file under the source condition and a leaking file by default
    When the gate runs
    Then it returns 1 with the finding line of dist/index.js
    And the gate script, run as a process in that root with NODE_OPTIONS naming the source condition, exits 1 with the same line

  Scenario: [BG-06] data exports are not entries (valid)
    Given a published map with ".", "./presets/*.json" and "./package.json" and a clean built entry
    When the gate runs
    Then it returns 0 with "entries checked: 1"

  Scenario: [BG-07] a missing build is reported for every file before anything is probed (exceptional)
    Given "alpha" and "beta" without their built files and "gamma" with a leaking built file
    When the gate runs
    Then it returns 2 and standard error holds "packages/alpha/dist/index.js not found; run the build first" and the same line for "beta"
    And nothing about "leakedByBuild" is printed and standard output is empty

  Scenario: [BG-08] an entry that cannot be imported is an error (exceptional)
    Given a built entry whose top level throws "fixture refuses to load"
    When the gate runs
    Then it returns 2 and standard error holds "cannot probe" and "fixture refuses to load"

  Scenario Outline: [BG-09] a published map the probe cannot follow is refused (exceptional)
    Given "alpha" publishes <map>
    When the gate runs
    Then it returns 2 with <message>

    Examples:
      | map | message |
      | {"./features/*": "./dist/features/*.js"} | alpha: export "./features/*" is a pattern |
      | {".": {"types": "./dist/index.d.ts"}} | alpha: export "." has no JavaScript target |
      | {".": {"@better-effect/source": "./src/index.ts"}} | alpha: export "." has no JavaScript target |
      | {".": ["./dist/index.js"]} | alpha: export "." has no JavaScript target |
      | {".": "dist/index.js"} | alpha: export "." has no JavaScript target |
      | {".": {"module-sync": "./dist/sync.js", "default": "./dist/index.js"}} | alpha: export "." has the unsupported condition "module-sync" |
      | {".": {"browser": "./dist/web.js", "default": "./dist/index.js"}} | alpha: export "." has the unsupported condition "browser" |
      | {".": {"node": {"import": "./dist/index.js"}}} | alpha: export "." condition "node" does not name a file |
      | {"import": "./dist/index.js"} | alpha: export "import" is not a subpath |
      | {".": "./dist/index.js#main"} | alpha: export "." target "./dist/index.js#main" is not a plain relative path |
      | {".": "./dist/a%2Fb.js"} | alpha: export "." target "./dist/a%2Fb.js" is not a plain relative path |
      | {".": {"default": "./dist/../src/index.js"}} | alpha: export "." target "./dist/../src/index.js" is not a plain relative path |
      | {".": "./node_modules/host/index.js"} | alpha: export "." target "./node_modules/host/index.js" is not a plain relative path |

  Scenario: [BG-10] nothing to probe is an error (exceptional)
    Given a root with an empty "packages" folder
    When the gate runs
    Then it returns 2 with "no published entry under packages"
    And for a root without that folder it returns 2 and standard error names "packages"

  Scenario: [BG-11] the gate takes no arguments (invalid)
    Given a leaking built entry
    When the gate runs with "--all"
    Then it returns 2 with "usage: check-built-globals.ts (no arguments)" and probes nothing

  Scenario: [BG-12] the repository runs the gate (valid)
    Given the repository
    Then the target "built-globals" of tools/project.json runs "node tools/scripts/check-built-globals.ts" with cache off
    And it depends on the "build" target of "packages/*"
    And scripts.check of package.json and the preflight command of docs/process.md hold "built-globals" in their "-t" lists

  Scenario Outline: [BG-13] the published target is the one Node picks, in manifest order (invalid)
    Given "alpha" publishes "." as <target>, and dist/first.js and dist/later.js leak
    When the gate runs
    Then it returns 1 and the only finding is that of dist/first.js

    Examples:
      | target |
      | {"default": "./dist/first.js", "import": "./dist/later.js"} |
      | {"node": "./dist/first.js", "import": "./dist/later.js"} |
      | {"require": "./dist/later.js", "development": {"default": "./dist/later.js"}, "types": "./dist/index.d.ts", "default": "./dist/first.js"} |

  Scenario Outline: [BG-14] a target that Node would not read as a plain file is refused before anything is probed (exceptional)
    Given "alpha" publishes <map> and the files <files>
    When the gate runs
    Then it returns 2, standard output is empty and standard error is the one line
      "alpha: export "<subpath>" target "<target>" is not a plain relative path"

    Examples:
      | map | files | subpath and target |
      | "." on "./dist/index.js?variant=published.js" | a leaking dist/index.js and a clean file of that literal name | ".", that target |
      | "." on a clean "./dist/clean.js", "./variant" on "./dist/index.js?variant=published.json" | a clean dist/clean.js and a leaking dist/index.js | "./variant", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/NODE_MODULES/module.js" | both files, clean | "./module", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/Node_Modules/module.js" | both files, clean | "./module", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/node_modules/module.js" | both files, clean | "./module", that target |

  Scenario: [BG-15] the published maps of this repository are accepted (valid)
    Given a fixture root that publishes the export maps of every package of this repository, with a clean file for each JavaScript target
    When the gate runs
    Then it returns 0 and counts every export that is neither "./package.json" nor a ".json" file

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../check-built-globals.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const GATE_SCRIPT = path.join(REPOSITORY, 'tools/scripts/check-built-globals.ts');
const SOURCE = '@better-effect/source';
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';
const CLEAN = 'export const clean = 1;\n';
const LEAK = 'globalThis.leakedByBuild = true;\nexport {};\n';

/** A published map, or the manifest field that holds it. */
type ExportMap = Readonly<Record<string, unknown>>;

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

function gate(root: string, args: readonly string[] = []): Run {
  const code = main(args, root);
  return { code, out: out.join('\n'), err: err.join('\n') };
}

/** A package that publishes `map` and holds `files`. */
function publishing(map: ExportMap, files: Readonly<Record<string, string>>): FixturePackage {
  return { files, packageJson: { type: 'module', publishConfig: { exports: map } } };
}

/** A package with the usual one-entry manifest whose built file holds `built`. */
function built(built: string, source = CLEAN): FixturePackage {
  return { files: { 'src/index.ts': source, 'dist/index.js': built } };
}

/** The line that reports the global that a leaking file of `alpha` adds. */
const finding = (file: string): string => `packages/alpha/${file}: added globalThis.leakedByBuild`;

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`not an object: ${JSON.stringify(value)}`);
  }
  return value as Readonly<Record<string, unknown>>;
}

const readText = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');
const readJson = (file: string): Readonly<Record<string, unknown>> =>
  record(JSON.parse(readText(file)));

/** The targets of the "-t" list of a command line. */
function targetList(command: string): readonly string[] {
  return / -t (\S+)/.exec(command)?.[1]?.split(',') ?? [];
}

describe('[check-built-globals] importing a built entry changes no global', () => {
  it('[BG-01] clean built entries pass (valid)', () => {
    const root = createFixtureRoot({ alpha: built(CLEAN), beta: built(CLEAN) });

    expect(gate(root)).toEqual({
      code: 0,
      out: 'built-globals: entries checked: 2, no global changed',
      err: '',
    });
  });

  it('[BG-02] a change made only by the built file is reported (invalid)', () => {
    const patched = `${LEAK}Array.prototype.at = () => undefined;\n`;
    const root = createFixtureRoot({ alpha: built(patched), beta: built(CLEAN) });

    expect(gate(root)).toEqual({
      code: 1,
      out: '',
      err: [
        finding('dist/index.js'),
        'packages/alpha/dist/index.js: changed Array.prototype.at',
        CLOSING,
      ].join('\n'),
    });
  });

  it('[BG-03] the published map decides what is probed (valid and invalid)', () => {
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

    expect(gate(root)).toEqual({
      code: 1,
      out: '',
      err: [finding('dist/extra.js'), CLOSING].join('\n'),
    });
  });

  it('[BG-04] a package without a published map is read without the source condition (invalid)', () => {
    const root = createFixtureRoot({
      alpha: {
        files: { 'src/index.ts': CLEAN, 'dist/index.js': LEAK },
        packageJson: {
          private: true,
          type: 'module',
          exports: { '.': { [SOURCE]: './src/index.ts', import: './dist/index.js' } },
        },
      },
    });

    expect(gate(root)).toMatchObject({
      code: 1,
      err: [finding('dist/index.js'), CLOSING].join('\n'),
    });
  });

  it('[BG-05] the probe runs without the source condition and inherited Node options (invalid)', () => {
    const root = createFixtureRoot({
      alpha: {
        files: { 'dist/index.js': "import '#variant';\n", 'source.js': CLEAN, 'built.js': LEAK },
        packageJson: {
          type: 'module',
          imports: { '#variant': { [SOURCE]: './source.js', default: './built.js' } },
          publishConfig: { exports: { '.': './dist/index.js' } },
        },
      },
    });

    expect(gate(root)).toMatchObject({
      code: 1,
      err: [finding('dist/index.js'), CLOSING].join('\n'),
    });
    const child = spawnSync(process.execPath, [GATE_SCRIPT], {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: `--conditions=${SOURCE}` },
      encoding: 'utf8',
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain(finding('dist/index.js'));
  });

  it('[BG-06] data exports are not entries (valid)', () => {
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

    expect(gate(root)).toMatchObject({
      code: 0,
      out: 'built-globals: entries checked: 1, no global changed',
    });
  });

  it('[BG-07] a missing build is reported for every file before anything is probed (exceptional)', () => {
    const unbuilt: FixturePackage = { files: { 'src/index.ts': CLEAN } };
    const root = createFixtureRoot({ alpha: unbuilt, beta: unbuilt, gamma: built(LEAK) });

    const result = gate(root);

    expect(result).toMatchObject({ code: 2, out: '' });
    expect(result.err).toContain('packages/alpha/dist/index.js not found; run the build first');
    expect(result.err).toContain('packages/beta/dist/index.js not found; run the build first');
    expect(result.err).not.toContain('leakedByBuild');
  });

  it('[BG-08] an entry that cannot be imported is an error (exceptional)', () => {
    const root = createFixtureRoot({
      alpha: built("throw new Error('fixture refuses to load');\n"),
    });

    const result = gate(root);

    expect(result.code).toBe(2);
    expect(result.err).toContain('cannot probe');
    expect(result.err).toContain('fixture refuses to load');
  });

  it.each<[map: ExportMap, message: string]>([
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
  ])(
    '[BG-09] a published map the probe cannot follow is refused: %j (exceptional)',
    (map, message) => {
      const root = createFixtureRoot({
        alpha: publishing(map, {
          'dist/index.js': CLEAN,
          'dist/sync.js': CLEAN,
          'dist/web.js': CLEAN,
          'src/index.js': CLEAN,
          'node_modules/host/index.js': CLEAN,
        }),
      });

      const result = gate(root);

      expect(result.code).toBe(2);
      expect(result.err).toContain(message);
    },
  );

  it('[BG-10] nothing to probe is an error (exceptional)', () => {
    const empty = createFixtureRoot({});
    mkdirSync(path.join(empty, 'packages'));

    const first = gate(empty);

    expect(first.code).toBe(2);
    expect(first.err).toContain('no published entry under packages');
    err = [];
    const second = gate(createFixtureRoot({}));
    expect(second.code).toBe(2);
    expect(second.err).toContain('packages');
  });

  it('[BG-11] the gate takes no arguments (invalid)', () => {
    const result = gate(createFixtureRoot({ alpha: built(LEAK) }), ['--all']);

    expect(result).toMatchObject({ code: 2, out: '' });
    expect(result.err).toContain('usage: check-built-globals.ts (no arguments)');
    expect(result.err).not.toContain('leakedByBuild');
  });

  it('[BG-12] the repository runs the gate (valid)', () => {
    const target = record(record(readJson('tools/project.json')['targets'])['built-globals']);
    const check = String(record(readJson('package.json')['scripts'])['check']);
    const preflight = readText('docs/process.md')
      .split('\n')
      .find((line) => line.startsWith('pnpm nx run-many -t typecheck lint test'));

    expect(target).toMatchObject({
      cache: false,
      dependsOn: [{ projects: ['packages/*'], target: 'build' }],
      options: { command: 'node tools/scripts/check-built-globals.ts' },
    });
    expect(targetList(check)).toContain('built-globals');
    expect(preflight?.split(/\s+/)).toContain('built-globals');
  });

  it.each<[target: ExportMap]>([
    [{ default: './dist/first.js', import: './dist/later.js' }],
    [{ node: './dist/first.js', import: './dist/later.js' }],
    [
      {
        require: './dist/later.js',
        development: { default: './dist/later.js' },
        types: './dist/index.d.ts',
        default: './dist/first.js',
      },
    ],
  ])('[BG-13] the published target is the one Node picks: %j (invalid)', (target) => {
    const root = createFixtureRoot({
      alpha: publishing({ '.': target }, { 'dist/first.js': LEAK, 'dist/later.js': LEAK }),
    });

    expect(gate(root)).toEqual({
      code: 1,
      out: '',
      err: [finding('dist/first.js'), CLOSING].join('\n'),
    });
  });

  const queried = './dist/index.js?variant=published.js';
  const queriedJson = './dist/index.js?variant=published.json';
  const reserved = ['NODE_MODULES', 'Node_Modules', 'node_modules'].map(
    (folder): [ExportMap, Readonly<Record<string, string>>, string, string] => [
      { '.': './dist/index.js', './module': `./dist/${folder}/module.js` },
      { 'dist/index.js': CLEAN, [`dist/${folder}/module.js`]: CLEAN },
      './module',
      `./dist/${folder}/module.js`,
    ],
  );

  it.each<[map: ExportMap, files: Readonly<Record<string, string>>, subpath: string, to: string]>([
    [{ '.': queried }, { 'dist/index.js': LEAK, [queried.slice(2)]: CLEAN }, '.', queried],
    [
      { '.': './dist/clean.js', './variant': queriedJson },
      { 'dist/clean.js': CLEAN, 'dist/index.js': LEAK },
      './variant',
      queriedJson,
    ],
    ...reserved,
  ])(
    '[BG-14] a target Node would not read as a plain file is refused: %j (exceptional)',
    (map, files, subpath, to) => {
      const root = createFixtureRoot({ alpha: publishing(map, files) });

      expect(gate(root)).toEqual({
        code: 2,
        out: '',
        err: `alpha: export "${subpath}" target "${to}" is not a plain relative path`,
      });
    },
  );

  it('[BG-15] the published maps of this repository are accepted (valid)', () => {
    const folders = readdirSync(path.join(REPOSITORY, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    let entries = 0;
    const packages = folders.map((folder): [string, FixturePackage] => {
      const manifest = readJson(`packages/${folder}/package.json`);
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

    const result = gate(createFixtureRoot(Object.fromEntries(packages)));

    expect(entries).toBeGreaterThanOrEqual(folders.length);
    expect(result).toEqual({
      code: 0,
      out: `built-globals: entries checked: ${String(entries)}, no global changed`,
      err: '',
    });
  });
});
