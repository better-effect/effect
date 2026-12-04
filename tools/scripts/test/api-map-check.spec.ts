/*
@tools @PC-050 @PC-053
Feature: the committed API map is the generated one
  As a maintainer
  I want a check that fails when docs/api-map differs from what the generator writes
  So that no page of the map goes stale without a gate saying so

  Background:
    Given the fixture is a temporary root with one spec file "export {};" for every entry of the spec map,
      except core.d.ts, which declares an exported function "run"
    And it holds a package "@better-effect/core" whose src/index.ts is an exported function "run"
    And "generate" is the command with "--root <fixture>" and "check" is the command with "--check --root <fixture>",
      each run from the fixture root
    And a file is untouched when it keeps its bytes and its modification time, which is dated long ago
      before the command runs, so that a rewrite with the same text shows too

  Scenario: [MC-01] a generated map passes the check (valid)
    Given a generated fixture
    When check runs
    Then it returns 0 and prints only "api-map: <n> files in docs/api-map are current", where n is the number of pages
    And every file is untouched

  Scenario: [MC-02] a new export makes pages stale (invalid)
    Given a generated fixture whose package gets a second export "export const extra = 1;"
    When check runs
    Then it returns 1 and every file is untouched
    And the error lines are exactly "api-map: docs/api-map/README.md is stale; run pnpm nx run tools:api-map"
      and the same line for core.md

  Scenario: [MC-03] an export that moves inside its file leaves the map current (valid)
    Given a generated fixture whose export moves two lines down in the same file
    When check runs
    Then it returns 0 and every file is untouched
    And core.md links main as "[index.ts](../../packages/core/src/index.ts)" and the spec still as "core.d.ts#L1"

  Scenario: [MC-04] a missing page and a page that is not generated any more are named (invalid)
    Given a generated fixture with core.md deleted, an extra docs/api-map/old.md and a tracking.json holding "{}"
    When check runs
    Then it returns 1 and every file is untouched
    And the error lines are exactly "api-map: docs/api-map/core.md is missing; run pnpm nx run tools:api-map"
      and "api-map: docs/api-map/old.md is not generated any more; delete it"

  Scenario Outline: [MC-05] a wrong argument list writes nothing (invalid)
    Given the fixture and the arguments <arguments>, run from the fixture root
    When the command runs
    Then it returns 2 and every file of the fixture is untouched
    And the one error line is "api-map: <problem>; usage: api-map.ts [--check] [--root <dir>]"

    Examples:
      | arguments            | problem                  |
      | --root <root> --chek | unknown argument --chek  |
      | --root               | --root needs a directory |
      | --root --check       | --root needs a directory |

  Scenario: [MC-06] [regression] check on a root without specs fails and creates nothing (exceptional)
    Given an empty root
    When check runs
    Then it returns 2 with "docs/architecture/specs/api-sources not found"
    And nothing is created

  Scenario: [MC-07] the pages committed in the repository are the generated ones (valid)
    Given the repository
    When the pages generated from it, with its migration sources, are compared with docs/api-map
    Then there is no message

  Scenario: [MC-08] a committed page that cannot be read stops the check (exceptional)
    Given a generated fixture whose docs/api-map/core.md is replaced by a directory of that name
    When check runs
    Then it returns 2 and standard output is empty
    And standard error is one line that starts with "api-map: docs/api-map/core.md cannot be read:"
    And every other file of docs/api-map is untouched

Unit tests are generated from this BDD description.
*/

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
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { staleMessages } from '../api-map-check.ts';
import { OUT_DIR, SPECS_DIR } from '../api-map-model.ts';
import { generate, loadMigration, main, SPEC_MAP } from '../api-map.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REPOSITORY_TIMEOUT_MS = 120_000;
const MAIN_FILE = 'packages/core/src/index.ts';
const MAIN_SOURCE = 'export function run(): void {}\n';
const CORE_PAGE = `${OUT_DIR}/core.md`;
const USAGE = 'usage: api-map.ts [--check] [--root <dir>]';
/** The date every file gets before a command runs: a later write moves it, also with the same text. */
const LONG_AGO = new Date('2000-01-01T00:00:00Z');

const stale = (page: string): string =>
  `api-map: ${OUT_DIR}/${page} is stale; run pnpm nx run tools:api-map`;

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-check-'));
});
afterEach(() => {
  rs.restoreAllMocks();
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
  readdirSync(root, { recursive: true, encoding: 'utf8' }).sort();

/** Every entry below the fixture root by relative path: time and text of a file, or a mark for a folder. */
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

/** Dates every file below the fixture root long ago, then takes the snapshot. */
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

/** Runs the command from the fixture root and keeps what it prints. */
async function command(...args: readonly string[]): Promise<Outcome> {
  const out: string[] = [];
  const err: string[] = [];
  rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    out.push(parts.join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    err.push(parts.join(' '));
  });
  const code = await main(args, root);
  rs.restoreAllMocks();
  return { code, out, err };
}

const check = (): Promise<Outcome> => command('--check', '--root', root);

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
      const pages = generate(REPO_ROOT, SPEC_MAP, await loadMigration(REPO_ROOT));
      expect(staleMessages(REPO_ROOT, OUT_DIR, pages)).toEqual([]);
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
});
