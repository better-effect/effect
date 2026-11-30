/*
Feature: bench bundles with the CLI's own rslib and finds the entry itself
  As a developer whose project has no bundler and no src/index.ts
  I want better-effect bench to bundle with the rslib that ships with the CLI and to find (or be told) the entry
  So that a plain project is measured, and a project without any findable entry fails early with a clear message

  Background:
    Given a project directory and the side effects behind the Fs and Exec ports
    And entry detection reads only files of the project

  @T-1282
  Scenario: --entry names the entry and wins over every detection
    Given a project that also has a bundler config and a package.json main
    When the entry is resolved with the flag value "src/server.ts" and that file exists
    Then the map is { server: "src/server.ts" }

  @T-1282
  Scenario: a flag that names a missing file is a usage error
    When the entry is resolved with the flag value "src/nope.ts" and no such file exists
    Then it rejects with a BenchError coded "entry/missing", exit code 2, whose message contains "src/nope.ts"

  @T-1282
  Scenario: detection order without a flag
    Then the order is the bundler config source.entry, then package.json exports ".", module, main (each mapped to its source file under src/ when that file exists), then the conventional files src/index.ts, src/app.ts, src/main.ts, src/lambda.ts, src/handler.ts, src/server.ts, index.ts

  @T-1282
  Scenario: the bundler config of the project is used when it names an entry
    Given a rslib config whose source.entry is { app: "./src/app.ts" }
    When the entry is resolved without a flag
    Then the map is { app: "./src/app.ts" }

  @T-1282
  Scenario: package.json exports, module and main are mapped to their source file
    Given a package.json whose exports "." imports "./dist/lambda.mjs" and a file src/lambda.ts
    When the entry is resolved without a flag
    Then the map is { lambda: "src/lambda.ts" }
    And a package.json with only module "dist/worker.js" and a file src/worker.ts gives { worker: "src/worker.ts" }

  @T-1282
  Scenario: a manifest entry without a source file falls through to the conventional files
    Given a package.json main "dist/ghost.js" and no src/ghost.ts, but a file src/app.ts
    When the entry is resolved without a flag
    Then the map is { app: "src/app.ts" }

  @T-1282
  Scenario: the conventional files are tried in their documented order
    Given both src/app.ts and src/index.ts exist
    When the entry is resolved without a flag
    Then the map is { index: "src/index.ts" }

  @T-1282
  Scenario: a broken package.json does not stop detection
    Given a package.json that is not valid JSON and a file src/main.ts
    When the entry is resolved without a flag
    Then the map is { main: "src/main.ts" }

  @T-1282
  Scenario: no entry can be found
    Given a project with a package.json and no source file from the order
    When the entry is resolved without a flag
    Then it rejects with a BenchError coded "entry/missing", exit code 2
    And the message names the --entry flag

  @T-1282
  Scenario: bench reads --entry <path>
    When the bench arguments are "--entry src/app.ts --runs 3"
    Then the options hold entry "src/app.ts", runs 3
    And "--entry" without a value is a usage error that mentions --entry

  @T-1282
  Scenario: bench stops before it creates the before worktree when no entry is found
    Given a project without any findable entry
    When bench runs
    Then the exit code is 2, stderr names the --entry flag and no command was executed

  @T-1282
  Scenario: a project without its own rslib is built with the CLI's rslib
    Given the project has no node_modules/.bin/rslib
    When the bundle is measured
    Then every build runs "node <the rslib script of @rslib/core>" with the arguments build -c <config>
    And the generated config is used because the project has none

  @T-1282
  Scenario: a project with its own rslib keeps using it
    Given the project has node_modules/.bin/rslib and its own config
    When the bundle is measured
    Then the first build runs "pnpm exec rslib build" without a config argument

  @T-1282
  Scenario: a failed build with the CLI's rslib is reported as build/failed
    Given the project has no rslib of its own and the build exits 1 printing "boom"
    When the bundle is measured
    Then it rejects with a BenchError coded "build/failed", exit code 7, whose message contains "boom"

  @T-1282
  Scenario: the CLI's rslib script exists
    When the path of the CLI's own rslib is asked
    Then it is a file that exists


Unit tests are generated from this BDD description.
*/
import { access } from 'node:fs/promises';
import { afterAll, describe, expect, it } from '@rstest/core';
import { measureBundles, ownRslibScript } from '../src/bench/bundle.ts';
import { resolveBenchEntries } from '../src/bench/entry.ts';
import { BenchError } from '../src/bench/types.ts';
import { parseBenchArgs, runBenchCommand } from '../src/bench-command.ts';
import { nodeIo } from '../src/node-ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const ROOT = '/p';
const SIDE = { path: ROOT, gitSha: 'aaa111' };
const OUTPUT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(10);

function manifest(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ name: 'x', ...fields });
}

async function failureOf(run: Promise<unknown>): Promise<BenchError | undefined> {
  const caught = await run.then(
    () => undefined,
    (error: unknown) => error,
  );
  return caught instanceof BenchError ? caught : undefined;
}

describe('bench entry detection', () => {
  it('[T-1282] --entry names the entry and wins over every detection', async () => {
    const world = fakeWorld({
      files: {
        [`${ROOT}/src/server.ts`]: '',
        [`${ROOT}/src/index.ts`]: '',
        [`${ROOT}/package.json`]: manifest({ main: 'dist/index.js' }),
      },
    });
    expect(await resolveBenchEntries(ROOT, 'src/server.ts', world.ports)).toEqual({
      server: 'src/server.ts',
    });
  });

  it('[T-1282] a flag that names a missing file is a usage error', async () => {
    const world = fakeWorld({ files: { [`${ROOT}/src/index.ts`]: '' } });
    const error = await failureOf(resolveBenchEntries(ROOT, 'src/nope.ts', world.ports));
    expect(error?.code).toBe('entry/missing');
    expect(error?.exitCode).toBe(2);
    expect(error?.message).toContain('src/nope.ts');
  });

  it('[T-1282] the bundler config of the project is used when it names an entry', async () => {
    const dir = await makeProject({
      'rslib.config.ts': "export default { source: { entry: { app: './src/app.ts' } } };\n",
    });
    expect(await resolveBenchEntries(dir, undefined, realPorts)).toEqual({ app: './src/app.ts' });
  });

  it('[T-1282] package.json exports, module and main are mapped to their source file', async () => {
    const exported = fakeWorld({
      files: {
        [`${ROOT}/package.json`]: manifest({ exports: { '.': { import: './dist/lambda.mjs' } } }),
        [`${ROOT}/src/lambda.ts`]: '',
      },
    });
    expect(await resolveBenchEntries(ROOT, undefined, exported.ports)).toEqual({
      lambda: 'src/lambda.ts',
    });
    const viaModule = fakeWorld({
      files: {
        [`${ROOT}/package.json`]: manifest({ module: 'dist/worker.js' }),
        [`${ROOT}/src/worker.ts`]: '',
      },
    });
    expect(await resolveBenchEntries(ROOT, undefined, viaModule.ports)).toEqual({
      worker: 'src/worker.ts',
    });
  });

  it('[T-1282] a manifest entry without a source file falls through to the conventional files', async () => {
    const world = fakeWorld({
      files: {
        [`${ROOT}/package.json`]: manifest({ main: 'dist/ghost.js' }),
        [`${ROOT}/src/app.ts`]: '',
      },
    });
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toEqual({ app: 'src/app.ts' });
  });

  it('[T-1282] the conventional files are tried in their documented order', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/src/app.ts`]: '', [`${ROOT}/src/index.ts`]: '' },
    });
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toEqual({
      index: 'src/index.ts',
    });
  });

  it('[T-1282] a broken package.json does not stop detection', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/package.json`]: '{ not json', [`${ROOT}/src/main.ts`]: '' },
    });
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toEqual({
      main: 'src/main.ts',
    });
  });

  it('[T-1282] no entry can be found', async () => {
    const world = fakeWorld({ files: { [`${ROOT}/package.json`]: manifest({}) } });
    const error = await failureOf(resolveBenchEntries(ROOT, undefined, world.ports));
    expect(error?.code).toBe('entry/missing');
    expect(error?.exitCode).toBe(2);
    expect(error?.message).toContain('--entry');
  });
});

describe('bench arguments and early exit', () => {
  it('[T-1282] bench reads --entry <path>', () => {
    const parsed = parseBenchArgs(['--entry', 'src/app.ts', '--runs', '3']);
    expect(parsed.ok && parsed.options.entry).toBe('src/app.ts');
    expect(parsed.ok && parsed.options.runs).toBe(3);
    const missing = parseBenchArgs(['--entry']);
    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.message).toContain('--entry');
  });

  it('[T-1282] bench stops before it creates the before worktree when no entry is found', async () => {
    const dir = await makeProject({ 'package.json': manifest({}) });
    const world = fakeWorld();
    const err: string[] = [];
    const io = {
      ...nodeIo(dir),
      exec: world.ports.exec,
      err: (text: string) => void err.push(text),
      out: () => undefined,
    };
    expect(await runBenchCommand([], io)).toBe(2);
    expect(err.join('')).toContain('--entry');
    expect(world.execCalls).toEqual([]);
  });
});

describe('bench bundling with the CLI rslib', () => {
  const OWN = '/cli/rslib.js';
  const entries = { app: 'src/app.ts' };

  it('[T-1282] a project without its own rslib is built with the CLI rslib', async () => {
    const world = fakeWorld({ files: { [`${ROOT}/dist/app.mjs`]: OUTPUT } });
    await measureBundles(SIDE, entries, world.ports, { rslibScript: OWN });
    expect(world.execCalls.length).toBe(2);
    for (const call of world.execCalls) {
      expect(call.command).toBe('node');
      expect(call.args.slice(0, 2)).toEqual([OWN, 'build']);
      expect(call.args).toContain('-c');
    }
    expect(world.execCalls[0]?.args.at(-1)).toBe('rslib.be-bench.config.ts');
    expect(world.writes).toContain(`${ROOT}/rslib.be-bench.config.ts`);
  });

  it('[T-1282] a project with its own rslib keeps using it', async () => {
    const world = fakeWorld({
      files: {
        [`${ROOT}/node_modules/.bin/rslib`]: '',
        [`${ROOT}/rslib.config.ts`]: 'export default { output: { minify: true } };',
        [`${ROOT}/dist/app.mjs`]: OUTPUT,
      },
    });
    await measureBundles(SIDE, entries, world.ports, { rslibScript: OWN });
    expect(world.execCalls[0]).toEqual({
      command: 'pnpm',
      args: ['exec', 'rslib', 'build'],
      cwd: ROOT,
    });
  });

  it('[T-1282] a failed build with the CLI rslib is reported as build/failed', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/dist/app.mjs`]: OUTPUT },
      exec: () => ({ code: 1, stdout: '', stderr: 'boom' }),
    });
    const error = await failureOf(measureBundles(SIDE, entries, world.ports, { rslibScript: OWN }));
    expect(error?.code).toBe('build/failed');
    expect(error?.exitCode).toBe(7);
    expect(error?.message).toContain('boom');
  });

  it("[T-1282] the CLI's rslib script exists", async () => {
    await expect(access(ownRslibScript())).resolves.toBeUndefined();
  });
});
