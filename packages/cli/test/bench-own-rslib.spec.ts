import { causeOf } from '@better-effect/core';
import { access, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { nodeIo } from '../src/airlocks/node.ts';
import { measureBundles, ownRslibScript } from '../src/bench/bundle.ts';
import { resolveBenchEntries } from '../src/bench/entry.ts';
import { BenchError } from '../src/bench/types.ts';
import { parseBenchArgs, runBenchCommand } from '../src/bench-command.ts';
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
  const caught = await attempt(async () => run);
  if (caught.kind === 'ok') return undefined;
  const cause = causeOf(caught);
  return cause instanceof BenchError ? cause : undefined;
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
    expect(await resolveBenchEntries(ROOT, 'src/server.ts', world.ports)).toStrictEqual({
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

  it('[ACL-38] a flag that names an unreadable path is a usage error with the error code', async () => {
    const dir = await makeProject({});
    await symlink('second', join(dir, 'first'));
    await symlink('first', join(dir, 'second'));

    const error = await failureOf(resolveBenchEntries(dir, 'first', realPorts));

    expect(error?.code).toBe('entry/missing');
    expect(error?.exitCode).toBe(2);
    expect(error?.message).toBe(`--entry first: cannot be read in ${dir} (ELOOP)`);
  });

  it('[T-1282] the bundler config of the project is used when it names an entry', async () => {
    const dir = await makeProject({
      'rslib.config.ts': "export default { source: { entry: { app: './src/app.ts' } } };\n",
    });
    expect(await resolveBenchEntries(dir, undefined, realPorts)).toStrictEqual({
      app: './src/app.ts',
    });
  });

  it('[T-1282] package.json exports, module and main are mapped to their source file', async () => {
    const exported = fakeWorld({
      files: {
        [`${ROOT}/package.json`]: manifest({ exports: { '.': { import: './dist/lambda.mjs' } } }),
        [`${ROOT}/src/lambda.ts`]: '',
      },
    });
    expect(await resolveBenchEntries(ROOT, undefined, exported.ports)).toStrictEqual({
      lambda: 'src/lambda.ts',
    });
    const viaModule = fakeWorld({
      files: {
        [`${ROOT}/package.json`]: manifest({ module: 'dist/worker.js' }),
        [`${ROOT}/src/worker.ts`]: '',
      },
    });
    expect(await resolveBenchEntries(ROOT, undefined, viaModule.ports)).toStrictEqual({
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
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toStrictEqual({
      app: 'src/app.ts',
    });
  });

  it('[T-1282] the conventional files are tried in their documented order', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/src/app.ts`]: '', [`${ROOT}/src/index.ts`]: '' },
    });
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toStrictEqual({
      index: 'src/index.ts',
    });
  });

  it('[T-1282] a broken package.json does not stop detection', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/package.json`]: '{ not json', [`${ROOT}/src/main.ts`]: '' },
    });
    expect(await resolveBenchEntries(ROOT, undefined, world.ports)).toStrictEqual({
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
    expect(world.execCalls).toStrictEqual([]);
  });
});

describe('bench bundling with the CLI rslib', () => {
  const OWN = '/cli/rslib.js';
  const entries = { app: 'src/app.ts' };

  it('[T-1282] a project without its own rslib is built with the CLI rslib', async () => {
    const world = fakeWorld({ files: { [`${ROOT}/dist/app.mjs`]: OUTPUT } });
    await measureBundles(SIDE, entries, world.ports, { rslibScript: OWN });
    expect(world.execCalls).toHaveLength(2);
    for (const call of world.execCalls) {
      expect(call.command).toBe('node');
      expect(call.args.slice(0, 2)).toStrictEqual([OWN, 'build']);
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
    expect(world.execCalls[0]).toStrictEqual({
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
