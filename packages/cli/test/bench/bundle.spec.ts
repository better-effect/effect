import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from '@rstest/core';
import { rejectionOf } from '../../../kernel/test/support/thrown-by.ts';
import { brotliSize, gzipSize, measureBundles, readEntries } from '../../src/bench/bundle.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, readFileText, realPorts } from '../support/project.ts';
import { valueOfOp } from '../support/op-value.ts';

const SIDE: Worktree = { path: '/w', gitSha: 'aaa111' };
const RAW_TEXT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(40);
const MIN_TEXT = 'const a=b(c);'.repeat(40);

interface Fake {
  readonly ports: Ports;
  readonly builds: () => number;
}

function fake(options: {
  config: string;
  outputs: readonly string[];
  code?: number;
  stderr?: string;
  distFiles?: readonly string[];
}): Fake {
  let builds = 0;
  const exec: Exec = {
    run: async (): Promise<ExecResult> => {
      builds += 1;
      return Promise.resolve({
        code: options.code ?? 0,
        stdout: '',
        stderr: options.stderr ?? '',
      });
    },
  };
  const current = (): string =>
    options.outputs[Math.min(Math.max(builds, 1) - 1, options.outputs.length - 1)] ?? '';
  const fs: Fs = {
    readText: async (path) => {
      if (path === '/w/rslib.config.ts') {
        return Promise.resolve(options.config);
      }
      if (path.startsWith('/w/dist/')) {
        return Promise.resolve(current());
      }
      return Promise.reject(new Error(`missing: ${path}`));
    },
    writeText: async () => Promise.resolve(),
    exists: async (path) => Promise.resolve(path === '/w/rslib.config.ts' || path === '/w/dist'),
    list: async (dir) =>
      dir === '/w/dist'
        ? Promise.resolve(options.distFiles ?? ['lambda.mjs'])
        : Promise.resolve([]),
    rename: async () => Promise.resolve(),
    remove: async () => Promise.resolve(),
  };
  return { ports: { ...realPorts, exec, fs }, builds: () => builds };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

afterAll(cleanupProjects);

describe('bench bundle', () => {
  it('[bench-bundle] gzip and brotli sizes equal node:zlib', () => {
    const sample = bytes(RAW_TEXT);
    expect(gzipSize(sample)).toBe(gzipSync(sample, { level: 9 }).length);
    expect(brotliSize(sample)).toBe(
      brotliCompressSync(sample, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length,
    );
    const empty = new Uint8Array(0);
    expect(gzipSize(empty)).toBe(gzipSync(empty, { level: 9 }).length);
  });

  it('[bench-bundle] a project that already minifies is built once', async () => {
    const f = fake({ config: 'export default { output: { minify: true } };', outputs: [MIN_TEXT] });
    const sizes = await valueOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports));
    expect(f.builds()).toBe(1);
    const size = sizes['lambda'];
    expect(size?.raw).toBe(bytes(MIN_TEXT).length);
    expect(size?.min).toBe(size?.raw);
    expect(size?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
    expect(size?.minBrotli).toBe(brotliSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle] a project that does not minify gets a second, minified build', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT, MIN_TEXT] });
    const sizes = await valueOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports));
    expect(f.builds()).toBe(2);
    const size = sizes['lambda'];
    expect(size?.raw).toBe(bytes(RAW_TEXT).length);
    expect(size?.min).toBe(bytes(MIN_TEXT).length);
    expect(size?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
    expect(size?.minBrotli).toBe(brotliSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle] entries come from the rslib config source.entry', async () => {
    const dir = await makeProject({
      'rslib.config.ts': "export default { source: { entry: { index: './src/index.ts' } } };\n",
      'package.json': JSON.stringify({ exports: { '.': './dist/widget.js' } }),
      'src/widget.ts': 'export const widget = 1;\n',
    });
    const entries = await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts));
    expect(entries).toStrictEqual({ index: './src/index.ts' });
  });

  it('[UPBE-09] [regression] a missing module source falls through to the available main source', async () => {
    const withMain = await makeProject({
      'package.json': JSON.stringify({
        exports: {},
        module: 'dist/absent.js',
        main: 'dist/worker.js',
      }),
      'src/worker.ts': 'export const worker = 1;\n',
      'src/index.ts': 'export const index = 1;\n',
    });
    expect(await valueOfOp(readEntries({ path: withMain, gitSha: 'x' }, realPorts))).toStrictEqual({
      worker: 'src/worker.ts',
    });
    const without = await makeProject({
      'package.json': JSON.stringify({ name: 'x', main: 'dist/lambda.mjs' }),
      'src/lambda.ts': 'export const lambda = 1;\n',
    });
    expect(await valueOfOp(readEntries({ path: without, gitSha: 'x' }, realPorts))).toStrictEqual({
      lambda: 'src/lambda.ts',
    });
  });

  it('[UPBE-01] exports conditions choose the nested import source before module and main', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        exports: {
          '.': {
            types: './dist/types.d.ts',
            default: './dist/other.js',
            import: { default: './dist/widget.js' },
          },
        },
        module: './dist/module.js',
        main: './dist/index.js',
      }),
      'src/types.d.ts': '',
      'src/other.ts': '',
      'src/widget.ts': '',
      'src/index.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      widget: 'src/widget.ts',
    });
  });

  it('[UPBE-02] a CRLF manifest string export maps to its source file', async () => {
    const dir = await makeProject({
      'package.json': '{\r\n  "exports": "./dist/widget.js"\r\n}\r\n',
      'src/widget.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      widget: 'src/widget.ts',
    });
  });

  it('[UPBE-03] an unavailable export source falls through to module before main', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        exports: { '.': { require: './dist/missing.js' } },
        module: './dist/client.js',
        main: './dist/server.js',
      }),
      'src/client.ts': '',
      'src/server.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      client: 'src/client.ts',
    });
  });

  it('[UPBE-04] a require export maps a cjs target to its source', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ exports: { '.': { require: './dist/worker.cjs' } } }),
      'src/worker.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      worker: 'src/worker.ts',
    });
  });

  it('[UPBE-05] only a subpath and unusable fields fall through the conventional sources in order', async () => {
    const names = [
      'src/index.ts',
      'src/app.ts',
      'src/main.ts',
      'src/lambda.ts',
      'src/handler.ts',
      'src/server.ts',
      'index.ts',
    ];
    for (let index = 0; index < names.length; index += 1) {
      const available = names.slice(index);
      const files = Object.fromEntries(available.map((name) => [name, '']));
      const dir = await makeProject({
        'package.json': JSON.stringify({
          exports: { './sub': './dist/sub.js' },
          module: '',
          main: './dist/missing.js',
        }),
        'src/sub.ts': '',
        ...files,
      });
      const name = names[index] ?? '';
      const entry =
        name === 'index.ts' ? 'index' : (name.split('/').at(-1)?.replace('.ts', '') ?? '');
      expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
        [entry]: name,
      });
    }
  });

  it('[UPBE-06] an unusable manifest with no available source rejects with the exact missing-entry error', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ exports: null, module: [], main: false }),
    });
    const error = await rejectionOf(valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts)));
    expect(error).toBeInstanceOf(BenchError);
    expect(
      error instanceof BenchError
        ? { code: error.code, exitCode: error.exitCode, message: error.message }
        : {},
    ).toStrictEqual({
      code: 'entry/missing',
      exitCode: 2,
      message:
        'no entry found to bundle (tried the rslib config, package.json exports/module/main, src/index.ts, src/app.ts, src/main.ts, src/lambda.ts, src/handler.ts, src/server.ts, index.ts)',
    });
  });

  it('[UPBE-07] a rejected manifest read is propagated unchanged', async () => {
    const dir = await makeProject({ 'package.json': '{}' });
    const failure = new Error('read denied');
    const fs = { ...realPorts.fs, readText: async () => Promise.reject(failure) };
    const error = await rejectionOf(
      valueOfOp(readEntries({ path: dir, gitSha: 'x' }, { ...realPorts, fs })),
    );
    expect(error).toBe(failure);
  });

  it('[UPBE-08] malformed manifest JSON falls through to an available conventional source', async () => {
    const dir = await makeProject({ 'package.json': '{', 'src/main.ts': '' });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      main: 'src/main.ts',
    });
  });

  it('[UPBE-10] a root index file is used when the manifest is absent', async () => {
    const dir = await makeProject({ 'index.ts': '' });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      index: 'index.ts',
    });
  });

  it('[UPBE-14] repeated targets with spaces are listed once before conventional candidates', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        exports: './dist/my app.js',
        module: './dist/my app.js',
        main: './dist/my app.js',
      }),
    });
    const error = await rejectionOf(valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts)));
    expect(error instanceof Error ? error.message : '').toBe(
      'no entry found to bundle (tried the rslib config, package.json exports/module/main, src/my app.ts, src/index.ts, src/app.ts, src/main.ts, src/lambda.ts, src/handler.ts, src/server.ts, index.ts)',
    );
  });

  it('[UPBE-15] a rejected source existence probe is propagated unchanged', async () => {
    const dir = await makeProject({ 'package.json': '{}', 'src/index.ts': '' });
    const failure = new Error('probe denied');
    const fs = {
      ...realPorts.fs,
      exists: async (path: string) =>
        path.endsWith('/src/index.ts') ? Promise.reject(failure) : realPorts.fs.exists(path),
    };
    const error = await rejectionOf(
      valueOfOp(readEntries({ path: dir, gitSha: 'x' }, { ...realPorts, fs })),
    );
    expect(error).toBe(failure);
  });

  it('[UPBE-16] discovery reads the worktree path and filesystem getters once', async () => {
    const dir = await makeProject({ 'package.json': '{}', 'src/app.ts': '' });
    let pathReads = 0;
    let fsReads = 0;
    const side = Object.defineProperty({ gitSha: 'x' }, 'path', {
      get: () => {
        pathReads += 1;
        return dir;
      },
    }) as Worktree;
    const ports = Object.defineProperty({ ...realPorts }, 'fs', {
      get: () => {
        fsReads += 1;
        return realPorts.fs;
      },
    }) as Ports;
    expect(await valueOfOp(readEntries(side, ports))).toStrictEqual({ app: 'src/app.ts' });
    expect({ pathReads, fsReads }).toStrictEqual({ pathReads: 1, fsReads: 1 });
  });

  it('[UPBE-17] export conditions use import before default and require', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        exports: { '.': { import: '', default: './dist/client.js', require: './dist/other.js' } },
      }),
      'src/client.ts': '',
      'src/other.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      client: 'src/client.ts',
    });
  });

  it('[UPBE-18] an unsafe proto entry is skipped in favor of module', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        exports: { '.': './dist/__proto__.js' },
        module: './dist/worker.js',
      }),
      'src/__proto__.ts': '',
      'src/worker.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
      worker: 'src/worker.ts',
    });
  });

  it('[UPBE-20] node, module, browser and nested node exports each resolve their source', async () => {
    const values = [
      { node: './dist/widget.mjs' },
      { module: './dist/widget.mjs' },
      { browser: './dist/widget.mjs' },
      { node: { import: './dist/widget.mjs' } },
    ];
    for (const value of values) {
      const dir = await makeProject({
        'package.json': JSON.stringify({ exports: { '.': value } }),
        'src/widget.ts': '',
        'src/index.ts': '',
      });
      expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
        widget: 'src/widget.ts',
      });
    }
  });

  it('[UPBE-21] declaration-only conditions are skipped before module main and conventional sources', async () => {
    const names = ['src/worker.ts', 'src/server.ts', 'src/index.ts'];
    for (let index = 0; index < names.length; index += 1) {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          exports: {
            '.': { types: { import: './dist/widget.d.ts' }, 'types@>=5.2': './dist/widget.d.ts' },
          },
          module: './dist/worker.js',
          main: './dist/server.js',
        }),
        'src/widget.d.ts': '',
        ...Object.fromEntries(names.slice(index).map((name) => [name, ''])),
      });
      const selected = names[index] ?? '';
      const entry = selected.split('/').at(-1)?.replace('.ts', '') ?? '';
      expect(await valueOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts))).toStrictEqual({
        [entry]: selected,
      });
    }
  });

  it('[UPBE-22] node wins over browser while require wins when it is present at the end', async () => {
    const first = await makeProject({
      'package.json': JSON.stringify({
        exports: { '.': { deno: null, node: './dist/node.js', browser: './dist/browser.js' } },
      }),
      'src/node.ts': '',
      'src/browser.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: first, gitSha: 'x' }, realPorts))).toStrictEqual({
      node: 'src/node.ts',
    });
    const second = await makeProject({
      'package.json': JSON.stringify({
        exports: {
          '.': {
            deno: null,
            node: './dist/node.js',
            browser: './dist/browser.js',
            require: './dist/worker.js',
          },
        },
      }),
      'src/node.ts': '',
      'src/browser.ts': '',
      'src/worker.ts': '',
    });
    expect(await valueOfOp(readEntries({ path: second, gitSha: 'x' }, realPorts))).toStrictEqual({
      worker: 'src/worker.ts',
    });
  });

  it('[UPBE-11] the exports source is written into the generated config used by both builds', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ exports: { '.': './dist/widget.js' } }),
      'src/widget.ts': 'export const widget = 1;\n',
      'src/index.ts': 'export const index = 1;\n',
      'dist/widget.mjs': 'export default 1;\n',
    });
    const builds: { readonly command: string; readonly args: readonly string[] }[] = [];
    const ports: Ports = {
      ...realPorts,
      exec: {
        run: async (command, args) => {
          builds.push({ command, args });
          return Promise.resolve({ code: 0, stdout: '', stderr: '' });
        },
      },
    };
    const side: Worktree = { path: dir, gitSha: 'x' };
    const entries = await valueOfOp(readEntries(side, ports));
    expect(entries).toStrictEqual({ widget: 'src/widget.ts' });
    await valueOfOp(measureBundles(side, entries, ports));

    expect(
      await readFileText(dir, 'rslib.be-bench.config.ts').then((text) => text.split('\n')[0]),
    ).toBe('const entry = {"widget":"src/widget.ts"};');
    expect(builds.map(({ command, args }) => [command, ...args.slice(-3)])).toStrictEqual([
      ['node', 'build', '-c', 'rslib.be-bench.config.ts'],
      ['node', 'build', '-c', 'rslib.be-minify.config.ts'],
    ]);
  });

  it('[bench-bundle] a failed build is reported as build/failed with exit 7', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], code: 1, stderr: 'boom' });
    const error = await rejectionOf(
      valueOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports)),
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof BenchError && error.exitCode).toBe(7);
    expect(error instanceof Error && error.message).toContain('boom');
  });

  it('[bench-bundle] a build that leaves no output for an entry is reported as build/failed', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], distFiles: ['other.mjs'] });
    const error = await rejectionOf(
      valueOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports)),
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof Error && error.message).toContain('lambda');
  });
});
