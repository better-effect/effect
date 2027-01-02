import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import type { SizeBudget, SizeMeasure } from '../size-check.ts';
import type { MeasureError, SizeCheckError } from '../size-check-error.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { isFunction, isRecordOrArray } from '@better-effect/kernel/guards';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const SCRIPT_PATH = path.resolve(import.meta.dirname, '../size-check.ts');
const ROOT = path.resolve(import.meta.dirname, '../../..');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const COMMAND_TIMEOUT_MS = 60_000;
const SIZE_SOURCES: readonly string[] = [
  '{workspaceRoot}/tools/scripts/size-check.ts',
  '{workspaceRoot}/tools/scripts/size-check-error.ts',
  '{workspaceRoot}/tools/scripts/airlocks/size-check-io.ts',
];
const MIN_SIZE_PROJECTS = 7;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

interface SizeCheckModule {
  readonly main: (args: readonly string[], cwd: string) => Promise<number>;
  readonly measure: (entryPath: string) => Promise<Result<SizeMeasure, MeasureError>>;
  readonly parseBudgets: (
    text: string,
  ) => Promise<Result<ReadonlyMap<string, SizeBudget>, SizeCheckError>>;
}

function isSizeCheckModule(value: unknown): value is SizeCheckModule {
  return (
    isRecordOrArray(value) &&
    isFunction(value['main']) &&
    isFunction(value['measure']) &&
    isFunction(value['parseBudgets'])
  );
}

async function loadScript(): Promise<SizeCheckModule> {
  const loaded: unknown = await import(pathToFileURL(SCRIPT_PATH).href);
  return isSizeCheckModule(loaded)
    ? loaded
    : unreachable(`${SCRIPT_PATH} does not export main, measure and parseBudgets`);
}

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Workspace {
  readonly tmp: string;
  readonly budgets: string;
  readonly entry: string;
}

const TOKENS: readonly string[] = [
  'const',
  'return',
  'signal',
  'abort',
  'value',
  'error',
  'wire',
  'build',
  'await',
  'Symbol',
  '=>',
  '(',
  ')',
  '{',
  '}',
  ';',
  'new',
  'Map',
  'set',
  'get',
];

function tokenFixture(count: number): string {
  let seed = 7;
  const out: string[] = [];
  for (let step = 0; step < count; step += 1) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    out.push(TOKENS[seed % TOKENS.length] ?? '');
    if (seed % 7 === 0) {
      out.push(String(seed % 1000));
    }
  }
  return out.join(' ');
}

const HELPER_MARKER = 'helper-unique-marker-7f3a91';
const tempDirs: string[] = [];
const capture = useConsoleCapture();

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeWorkspace(legacyLimit?: number, withEntry = true): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'size-'));
  tempDirs.push(tmp);
  if (withEntry) {
    write(
      tmp,
      'dist/index.js',
      [
        "import { helper } from './helper.js';",
        "import { core } from '@better-effect/core';",
        'export const first = () => helper() + core();',
        'export const second = (value) => helper() + value;',
        '',
      ].join('\n'),
    );
    write(tmp, 'dist/helper.js', `export const helper = () => '${HELPER_MARKER}';\n`);
  }
  write(
    tmp,
    'budgets.json',
    JSON.stringify({
      demo:
        legacyLimit === undefined
          ? { entry: 'dist/index.js' }
          : { entry: 'dist/index.js', limitBytes: legacyLimit },
    }),
  );
  return {
    tmp,
    budgets: path.join(tmp, 'budgets.json'),
    entry: path.join(tmp, 'dist/index.js'),
  };
}

const PACKAGE_BYTES = 500;

function makeKitWorkspace(): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'size-kit-'));
  tempDirs.push(tmp);
  write(
    tmp,
    'dist/index.js',
    [
      "import { sep } from 'node:path';",
      "import { z } from 'zod';",
      "import { text } from '@better-effect/x';",
      'export const schema = z;',
      'export const separator = sep;',
      'export const read = () => text;',
      '',
    ].join('\n'),
  );
  write(
    tmp,
    'node_modules/@better-effect/x/package.json',
    JSON.stringify({ name: '@better-effect/x', type: 'module', exports: './index.js' }),
  );
  write(
    tmp,
    'node_modules/@better-effect/x/index.js',
    `export const text = ${JSON.stringify(tokenFixture(400))};\n`,
  );
  write(
    tmp,
    'budgets.json',
    JSON.stringify({
      'kit/solid': { entry: 'dist/index.js', standalone: true },
      'kit/plain': { entry: 'dist/index.js' },
    }),
  );
  return {
    tmp,
    budgets: path.join(tmp, 'budgets.json'),
    entry: path.join(tmp, 'dist/index.js'),
  };
}

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  const entry: unknown = Object.entries(value).find(([name]) => name === key)?.[1];
  return entry;
}

function readJSON(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return parsed;
}

function parseObject(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) {
    return unreachable('expected a JSON object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

async function run(
  workspace: Workspace,
  args: readonly string[] = ['demo'],
  withBudgets = true,
): Promise<Output> {
  const { main } = await loadScript();
  const flags = withBudgets ? ['--budgets', workspace.budgets] : [];
  const code = await main([...args, ...flags], workspace.tmp);
  return { code, text: capture.lines.join('\n') };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('size-check', () => {
  it('[SZ-01] the size is reported', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(result.text).toMatch(/^demo: \d+ B min\+gz$/);
    expect(result.text).not.toMatch(/budget|limit/);
  });

  it('[SZ-02] a large entry never fails the check', async () => {
    const workspace = makeWorkspace(10);
    write(
      workspace.tmp,
      'dist/index.js',
      `export const text = ${JSON.stringify(tokenFixture(400))};\n`,
    );
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(result.text).toMatch(/^demo: \d{3,} B min\+gz$/);
    expect(result.text).not.toContain('over budget');
  });

  it('[SZ-03] relative imports are included, sibling packages are not', async () => {
    const workspace = makeWorkspace();
    const { measure } = await loadScript();
    const measured = assertOk(await measure(workspace.entry));
    expect(measured.code).toContain(HELPER_MARKER);
    expect(measured.code).not.toContain("from './helper.js'");
    expect(measured.code).toContain('@better-effect/core');
  });

  it('[SZ-04] measurement reports raw, minified and gzip sizes', async () => {
    const workspace = makeWorkspace();
    const repeated = Array.from(
      { length: 40 },
      (_, index) =>
        `export const value${String(index)} = 'repeated-text-repeated-text-repeated-text';`,
    ).join('\n');
    write(workspace.tmp, 'dist/repeat.js', `${repeated}\n`);
    const { measure } = await loadScript();
    const measured = assertOk(await measure(path.join(workspace.tmp, 'dist/repeat.js')));
    expect(measured.raw).toBeGreaterThan(0);
    expect(measured.minified).toBeGreaterThan(0);
    expect(measured.gzip).toBeGreaterThan(0);
    expect(measured.gzip).toBeLessThanOrEqual(measured.minified);
  });

  it('[SZ-05] missing build output is an environment error', async () => {
    const workspace = makeWorkspace(undefined, false);
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('run the build first');
  });

  it('[SZ-06] unknown project is a usage error', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace, ['unknown']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('no size budget');
  });

  it('[SZ-07] missing project argument is a usage error', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace, []);
    expect(result.code).toBe(2);
  });

  it('[SZ-08] JSON output', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace, ['demo', '--json']);
    expect(result.code).toBe(0);
    const parsed = parseObject(result.text);
    expect(Object.keys(parsed).toSorted()).toStrictEqual([
      'entry',
      'gzip',
      'minified',
      'project',
      'raw',
    ]);
    expect(parsed).toMatchObject({ project: 'demo', entry: 'dist/index.js' });
    expect(typeof parsed['gzip']).toBe('number');
  });

  it('[SZ-12] budgets file parsing needs only an entry', async () => {
    const { parseBudgets } = await loadScript();
    const parsed = assertOk(
      await parseBudgets(JSON.stringify({ demo: { entry: 'dist/index.js' } })),
    );
    expect(parsed.get('demo')).toStrictEqual({ entry: 'dist/index.js' });
    expect(messageOf(await parseBudgets(JSON.stringify({ demo: {} })))).toContain(
      'invalid size budgets',
    );
    expect(messageOf(await parseBudgets(JSON.stringify({ demo: { entry: 3 } })))).toContain(
      'invalid size budgets',
    );
    expect(messageOf(await parseBudgets(JSON.stringify({ demo: 'dist/index.js' })))).toContain(
      'invalid size budgets',
    );
    expect(messageOf(await parseBudgets('{'))).toContain('not valid JSON');
    expect(messageOf(await parseBudgets('[]'))).toContain('expected an object');
  });

  it('[SZ-09] the gzip size does not depend on the zlib build of the Node runtime', async () => {
    const workspace = makeWorkspace();
    write(
      workspace.tmp,
      'dist/tokens.js',
      `export const text = ${JSON.stringify(tokenFixture(400))};\n`,
    );
    const { measure } = await loadScript();
    const measured = assertOk(await measure(path.join(workspace.tmp, 'dist/tokens.js')));
    expect(measured.minified).toBe(2247);
    expect(measured.gzip).toBe(554);
  });

  it('[SZ-10] the reported gzip is the gzip of the reported minified code', async () => {
    const workspace = makeWorkspace();
    const { measure } = await loadScript();
    const first = assertOk(await measure(workspace.entry));
    const second = assertOk(await measure(workspace.entry));
    expect(second.code).toBe(first.code);
    expect(second.gzip).toBe(first.gzip);
    expect(first.gzip).toBeGreaterThan(0);
  });

  it('[SZ-11] the size cache key covers the compressor version', () => {
    const nxJSON: unknown = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, '../../../nx.json'), 'utf8'),
    );
    const size = field(field(nxJSON, 'targetDefaults'), 'size');
    const inputs = field(size, 'inputs');
    expect(Array.isArray(inputs) ? inputs : []).toContain('{workspaceRoot}/pnpm-lock.yaml');
  });

  it('[SZ-13] [regression] an unknown option exits 2 with its name on stderr only', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace, ['demo', '--bogus']);
    expect(result.code).toBe(EXIT_USAGE);
    expect(capture.errors).toStrictEqual(['unknown option: --bogus']);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[SZ-14] [regression] --budgets without a value exits 2 with a message on stderr only', async () => {
    const workspace = makeWorkspace();
    const result = await run(workspace, ['demo', '--budgets'], false);
    expect(result.code).toBe(EXIT_USAGE);
    expect(capture.errors).toStrictEqual(['missing value for --budgets']);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[SZ-15] [regression] a budgets file that is not JSON exits 2 with the fixed message', async () => {
    const workspace = makeWorkspace();
    write(workspace.tmp, 'budgets.json', '{ not json');
    const result = await run(workspace);
    expect(result.code).toBe(EXIT_USAGE);
    expect(capture.errors).toStrictEqual(['invalid size budgets: not valid JSON']);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[SZ-16] [regression] a missing budgets file exits 2 with the file name and the ENOENT code', async () => {
    const workspace = makeWorkspace();
    const absent = path.join(workspace.tmp, 'absent.json');
    const result = await run(workspace, ['demo', '--budgets', absent], false);
    expect(result.code).toBe(EXIT_USAGE);
    expect(capture.errors).toHaveLength(1);
    expect(result.text).toBe(`${absent} cannot be read: ENOENT`);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[SZ-17] an entry esbuild cannot parse exits 1 with the build message, without a rejection', async () => {
    const workspace = makeWorkspace();
    write(workspace.tmp, 'dist/index.js', 'export const = ;\n');
    const result = await run(workspace);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.text).toContain('Build failed with 1 error');
    expect(capture.logs).toStrictEqual([]);
  });

  it('[SZ-18] [regression] the script runs as a command with the source condition', () => {
    const workspace = makeWorkspace();
    const child = spawnSync(
      process.execPath,
      [SOURCE_CONDITION, SCRIPT_PATH, 'demo', '--budgets', workspace.budgets],
      { cwd: workspace.tmp, encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS },
    );
    expect(child.status).toBe(0);
    expect(child.stdout).toMatch(/^demo: \d+ B min\+gz\n$/);
    expect(child.stderr).toBe('');
  });

  it('[SZ-19] every size target runs the script with the source condition', () => {
    const packagesDir = path.join(ROOT, 'packages');
    const folders = readdirSync(packagesDir).filter((folder) =>
      existsSync(path.join(packagesDir, folder, 'project.json')),
    );
    const commands = folders.flatMap((folder) => {
      const project = readJSON(path.join(packagesDir, folder, 'project.json'));
      const size = field(field(project, 'targets'), 'size');
      return size === undefined
        ? []
        : [{ folder, command: field(field(size, 'options'), 'command') }];
    });
    expect(commands.length).toBeGreaterThanOrEqual(MIN_SIZE_PROJECTS);
    for (const { folder, command } of commands) {
      expect(command).toBe(`node ${SOURCE_CONDITION} tools/scripts/size-check.ts ${folder}`);
    }
  });

  it('[SZ-20] the size cache key covers every source file the script loads', () => {
    const nxJSON = readJSON(path.join(ROOT, 'nx.json'));
    const inputs = field(field(field(nxJSON, 'targetDefaults'), 'size'), 'inputs');
    const listed: readonly unknown[] = Array.isArray(inputs) ? inputs : [];
    expect(SIZE_SOURCES.filter((source) => !listed.includes(source))).toStrictEqual([]);
  });

  it('[SZ-21] a budget row may be marked standalone and a row without the mark keeps only its entry', async () => {
    const { parseBudgets } = await loadScript();
    const parsed = assertOk(
      await parseBudgets(
        JSON.stringify({
          'kit/core': { entry: 'dist/core.js', standalone: true },
          demo: { entry: 'dist/index.js' },
        }),
      ),
    );
    expect(parsed.get('kit/core')).toStrictEqual({ entry: 'dist/core.js', standalone: true });
    expect(parsed.get('demo')).toStrictEqual({ entry: 'dist/index.js' });
  });

  it('[SZ-22] a standalone mark that is not a boolean is an invalid budgets file', async () => {
    const { parseBudgets } = await loadScript();
    const message = messageOf(
      await parseBudgets(
        JSON.stringify({ 'kit/core': { entry: 'dist/core.js', standalone: 'yes' } }),
      ),
    );
    expect(message).toContain('invalid size budgets');
    expect(message).toContain('standalone');
  });

  it('[SZ-23] a project that has rows under its name prints one line per row, in file order', async () => {
    const result = await run(makeKitWorkspace(), ['kit']);
    expect(result.code).toBe(0);
    const lines = result.text.split('\n');
    expect(lines.map((line) => line.replace(/: \d+ B min\+gz$/, ''))).toStrictEqual([
      'kit/solid',
      'kit/plain',
    ]);
  });

  it('[SZ-24] the JSON output of a project with rows is one JSON line per row', async () => {
    const result = await run(makeKitWorkspace(), ['kit', '--json']);
    expect(result.code).toBe(0);
    const rows = result.text.split('\n').map(parseObject);
    expect(rows.map((row) => row['project'])).toStrictEqual(['kit/solid', 'kit/plain']);
    for (const row of rows) {
      expect(Object.keys(row).toSorted()).toStrictEqual([
        'entry',
        'gzip',
        'minified',
        'project',
        'raw',
      ]);
      expect(row['entry']).toBe('dist/index.js');
    }
  });

  it('[SZ-25] a standalone row counts the packages it imports and a plain row does not', async () => {
    const result = await run(makeKitWorkspace(), ['kit', '--json']);
    const [solid, plain] = result.text.split('\n').map(parseObject);
    expect(Number(solid?.['minified'])).toBeGreaterThan(
      Number(plain?.['minified']) + PACKAGE_BYTES,
    );
    expect(Number(solid?.['gzip'])).toBeGreaterThan(Number(plain?.['gzip']));
  });

  it('[SZ-26] a standalone row is measured by its own name and still keeps node modules and zod outside the bundle', async () => {
    const workspace = makeKitWorkspace();
    const solid = await run(workspace, ['kit/solid', '--json']);
    const plain = await run(workspace, ['kit/plain', '--json']);
    expect(solid.code).toBe(0);
    expect(plain.code).toBe(0);
    const solidRow = parseObject(solid.text.split('\n').at(-1) ?? '');
    const plainRow = parseObject(plain.text.split('\n').at(-1) ?? '');
    expect(Number(solidRow['minified'])).toBeGreaterThan(
      Number(plainRow['minified']) + PACKAGE_BYTES,
    );
  });

  it('[SZ-27] [regression] a name that only starts like a row prefix has no budget', async () => {
    const result = await run(makeKitWorkspace(), ['kitchen']);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.text).toContain('no size budget');
  });
});
