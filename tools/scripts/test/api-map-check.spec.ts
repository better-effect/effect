import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { staleMessages } from '../api-map-check.ts';
import { ApiMapError } from '../api-map-error.ts';
import { OUT_DIR, SPECS_DIR } from '../api-map-model.ts';
import { generate, loadMigration, main, SPEC_MAP } from '../api-map.ts';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REPOSITORY_TIMEOUT_MS = 120_000;
const MAIN_FILE = 'packages/core/src/index.ts';
const MAIN_SOURCE = 'export function run(): void {}\n';
const CORE_PAGE = `${OUT_DIR}/core.md`;
const USAGE = 'usage: api-map.ts [--check] [--root <dir>]';
const LONG_AGO = new Date('2000-01-01T00:00:00Z');

const stale = (page: string): string =>
  `api-map: ${OUT_DIR}/${page} is stale; run pnpm nx run tools:api-map`;

let root = '';
const capture = useConsoleCapture();

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-check-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (file: string, content: string): void => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
};

function writeFixture(): void {
  for (const entry of SPEC_MAP) write(`${SPECS_DIR}/${entry.spec}`, 'export {};\n');
  write(`${SPECS_DIR}/core.d.ts`, 'export declare function run(): void;\n');
  write(
    'packages/core/package.json',
    JSON.stringify({ name: '@better-effect/core', exports: { '.': './src/index.ts' } }),
  );
  write(MAIN_FILE, MAIN_SOURCE);
}

const entries = (): readonly string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' }).toSorted();

function snapshot(): Readonly<Record<string, string>> {
  return Object.fromEntries(
    entries().map((name) => {
      const full = path.join(root, name);
      const found = statSync(full);
      if (found.isDirectory()) return [name, '<folder>'];
      return [name, `${String(found.mtimeMs)}\n${readFileSync(full, 'utf8')}`];
    }),
  );
}

function agedSnapshot(): Readonly<Record<string, string>> {
  for (const name of entries()) {
    const full = path.join(root, name);
    if (statSync(full).isFile()) utimesSync(full, LONG_AGO, LONG_AGO);
  }
  return snapshot();
}

interface Outcome {
  readonly code: number;
  readonly out: readonly string[];
  readonly err: readonly string[];
}

async function command(...args: readonly string[]): Promise<Outcome> {
  const code = await main(args, root);
  return { code, out: capture.logs.splice(0), err: capture.errors.splice(0) };
}

const check = async (): Promise<Outcome> => command('--check', '--root', root);

async function generatedFixture(): Promise<void> {
  writeFixture();
  const generated = await command('--root', root);
  expect(generated.code).toBe(0);
}

describe('tools/api-map-check', () => {
  it('[MC-01] a generated map passes the check (valid)', async () => {
    await generatedFixture();
    const before = agedSnapshot();
    const pages = readdirSync(path.join(root, OUT_DIR)).filter((name) => name.endsWith('.md'));
    expect(await check()).toEqual({
      code: 0,
      out: [`api-map: ${String(pages.length)} files in ${OUT_DIR} are current`],
      err: [],
    });
    expect(snapshot()).toEqual(before);
  });

  it('[MC-02] a new export makes pages stale (invalid)', async () => {
    await generatedFixture();
    write(MAIN_FILE, `${MAIN_SOURCE}export const extra = 1;\n`);
    const before = agedSnapshot();
    const result = await check();
    expect(result.code).toBe(1);
    expect(result.err).toEqual([stale('README.md'), stale('core.md')]);
    expect(snapshot()).toEqual(before);
  });

  it('[MC-03] an export that moves inside its file leaves the map current (valid)', async () => {
    await generatedFixture();
    write(MAIN_FILE, `\n\n${MAIN_SOURCE}`);
    const before = agedSnapshot();
    const result = await check();
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(snapshot()).toEqual(before);
    const page = readFileSync(path.join(root, CORE_PAGE), 'utf8');
    expect(page).toContain('[index.ts](../../packages/core/src/index.ts)');
    expect(page).toContain('core.d.ts#L1');
  });

  it('[MC-04] a missing page and a page that is not generated any more are named (invalid)', async () => {
    await generatedFixture();
    rmSync(path.join(root, CORE_PAGE));
    write(`${OUT_DIR}/old.md`, '# old\n');
    write(`${OUT_DIR}/tracking.json`, '{}');
    const before = agedSnapshot();
    const result = await check();
    expect(result.code).toBe(1);
    expect(result.err).toEqual([
      `api-map: ${CORE_PAGE} is missing; run pnpm nx run tools:api-map`,
      `api-map: ${OUT_DIR}/old.md is not generated any more; delete it`,
    ]);
    expect(snapshot()).toEqual(before);
  });

  it.each([
    ['--root <root> --chek', ['--root', '<root>', '--chek'], 'unknown argument --chek'],
    ['--root', ['--root'], '--root needs a directory'],
    ['--root --check', ['--root', '--check'], '--root needs a directory'],
  ] as const)(
    '[MC-05] a wrong argument list writes nothing (invalid): %s',
    async (_title, args, problem) => {
      writeFixture();
      const before = agedSnapshot();
      const result = await command(...args.map((arg) => (arg === '<root>' ? root : arg)));
      expect(result).toEqual({ code: 2, out: [], err: [`api-map: ${problem}; ${USAGE}`] });
      expect(snapshot()).toEqual(before);
    },
  );

  it('[MC-06] [regression] check on a root without specs fails and creates nothing (exceptional)', async () => {
    const result = await check();
    expect(result.code).toBe(2);
    expect(result.err).toEqual([`${SPECS_DIR} not found`]);
    expect(snapshot()).toEqual({});
  });

  it(
    '[MC-07] the pages committed in the repository are the generated ones (valid)',
    async () => {
      const migration = valueOf(await loadMigration(REPO_ROOT));
      const pages = valueOf(await generate(REPO_ROOT, SPEC_MAP, migration));
      expect(valueOf(await staleMessages(REPO_ROOT, OUT_DIR, pages))).toEqual([]);
    },
    REPOSITORY_TIMEOUT_MS,
  );

  it('[MC-08] a committed page that cannot be read stops the check (exceptional)', async () => {
    await generatedFixture();
    rmSync(path.join(root, CORE_PAGE));
    mkdirSync(path.join(root, CORE_PAGE));
    const before = agedSnapshot();
    const result = await check();
    expect(result.code).toBe(2);
    expect(result.out).toEqual([]);
    expect(result.err).toHaveLength(1);
    expect(result.err[0]?.startsWith(`api-map: ${CORE_PAGE} cannot be read: `)).toBe(true);
    expect(result.err[0]).not.toContain('\n');
    expect(snapshot()).toEqual(before);
  });

  it('[ACL-83] [regression] ApiMapError carries its name and the given message (valid)', () => {
    const error = new ApiMapError({ message: 'api-map: nothing to read' });
    expect(error.name).toBe('ApiMapError');
    expect(error.message).toBe('api-map: nothing to read');
    expect(error).toBeInstanceOf(Error);
  });
});
