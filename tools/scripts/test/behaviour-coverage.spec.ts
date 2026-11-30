/*
Feature: Behaviour coverage of in-scope ledger rows
  Each in-scope row of kind "spec" must be referenced by at least one spec title "[B-<id>]"
  under packages/*\/test, unless the out-of-scope allow-list names it.

  Scenario: [BC-01] all spec rows of an enforced package are covered
    Given rows/core.jsonl has spec rows B-a-01 and B-a-02 and core is enforced
    And packages/core/test/a.spec.ts contains "[B-a-01]" and "[B-a-02]"
    When the report runs
    Then it exits 0 and prints "core: 2/2 spec rows covered"

  Scenario: [BC-02] an uncovered spec row of an enforced package fails
    Given core is enforced and B-a-02 is not referenced by any spec
    When the report runs
    Then it exits 1 and lists "B-a-02" under "core"

  Scenario: [BC-03] an uncovered row of a package that is not enforced is only pending
    Given schedule is not enforced and B-s-01 is not referenced
    When the report runs
    Then it exits 0 and prints "schedule: 0/1 spec rows covered (pending)"

  Scenario: [BC-04] allow-listed rows count as accounted for
    Given B-a-02 is listed in the allow-list with a reason
    When the report runs with core enforced
    Then it exits 0 and prints "1 allowed"

  Scenario: [BC-05] rows of kind open and na are reported but never required
    Given rows/core.jsonl also holds an open row and an na row
    When the report runs
    Then they are counted in the "open" and "na" totals and do not cause failure

  Scenario: [BC-06] out-of-scope row files are skipped
    Given rows/out-of-scope-wire-keyed.jsonl exists
    When the report runs
    Then no package named "out-of-scope-wire-keyed" appears in the report

  Scenario: [BC-07] a spec title with an id unknown to the ledger fails
    Given a spec contains "[B-does-not-exist]"
    When the report runs
    Then it exits 1 and prints "unknown ledger id B-does-not-exist"

  Scenario: [BC-08] an allow-list entry unknown to the ledger fails
    Given the allow-list names B-missing
    When the report runs
    Then it exits 1

  Scenario: [BC-09] a malformed row line is an error with its location
    Given line 2 of rows/core.jsonl is not valid JSON
    When the report runs
    Then it exits 2 and prints "rows/core.jsonl:2"

  Scenario: [BC-10] a missing rows folder skips coverage but still checks ids
    Given the rows folder does not exist
    When the report runs
    Then it prints a warning containing "rows not found" and exits 0 when all spec ids exist in the ledger

  Scenario: [BC-11] JSON output
    When the report runs with "--json"
    Then stdout is one JSON object with a "packages" array of { name, enforced, spec, covered, allowed, uncovered, open, na }

  Scenario: [BC-12] id extraction
    Then scanSpecIds("it('[B-Effect-coreconc01-01] runs', …) // @B-x-01") returns ["B-Effect-coreconc01-01"]

  # phase3 (T-601): the default ledger is the 2,152-row behaviour-ledger-all.jsonl

  @phase3
  Scenario: [BC-13] default ledger is the 2,152-row ledger
    Then DEFAULT_LEDGER is "docs/architecture/phase2/behaviour-ledger-all.jsonl"
    And that file at the repository root holds 2,152 rows

  @phase3
  Scenario: [BC-14] an id only in the new ledger (B-scope-misc02-01) is accepted
    Given the working directory holds both ledger files and only the new one has B-scope-misc02-01
    And a spec contains "[B-scope-misc02-01]"
    When the report runs without a "--ledger" option
    Then it exits 0 and prints no "unknown ledger id"

  @phase3
  Scenario: [BC-15] an unknown id still fails with the default ledger
    Given the working directory holds the new ledger without B-does-not-exist
    And a spec contains "[B-does-not-exist]"
    When the report runs without a "--ledger" option
    Then it exits 1 and prints "unknown ledger id B-does-not-exist"

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { DEFAULT_LEDGER, main, scanSpecIds } from '../behaviour-coverage.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Tree {
  readonly tmp: string;
  readonly rows: string;
  readonly ledger: string;
  readonly allow: string;
  readonly enforced: string;
  readonly packages: string;
}

interface Row {
  readonly id: string;
  readonly kind: 'spec' | 'open' | 'na';
}

const tempDirs: string[] = [];
let logged: string[] = [];

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function jsonl(rows: readonly Row[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
}

function specRows(...ids: readonly string[]): readonly Row[] {
  return ids.map((id) => ({ id, kind: 'spec' }));
}

function makeTree(options: {
  readonly rows: Readonly<Record<string, readonly Row[]>>;
  readonly enforced?: readonly string[];
  readonly allowed?: readonly string[];
  readonly specs?: Readonly<Record<string, string>>;
}): Tree {
  const tmp = mkdtempSync(path.join(tmpdir(), 'coverage-'));
  tempDirs.push(tmp);
  const tree: Tree = {
    tmp,
    rows: path.join(tmp, 'rows'),
    ledger: path.join(tmp, 'ledger.jsonl'),
    allow: path.join(tmp, 'allow.json'),
    enforced: path.join(tmp, 'enforced.json'),
    packages: path.join(tmp, 'packages'),
  };
  mkdirSync(tree.rows, { recursive: true });
  mkdirSync(tree.packages, { recursive: true });
  const everyRow: Row[] = [];
  for (const [name, rows] of Object.entries(options.rows)) {
    write(tree.rows, `${name}.jsonl`, jsonl(rows));
    everyRow.push(...rows);
  }
  write(tmp, 'ledger.jsonl', jsonl(everyRow));
  write(
    tmp,
    'allow.json',
    JSON.stringify({
      version: 1,
      rows: (options.allowed ?? []).map((id) => ({ id, reason: 'deliberately not built' })),
    }),
  );
  write(tmp, 'enforced.json', JSON.stringify({ packages: options.enforced ?? [] }));
  for (const [file, content] of Object.entries(options.specs ?? {})) {
    write(tree.packages, file, content);
  }
  return tree;
}

function flags(tree: Tree): readonly string[] {
  return [
    '--rows',
    tree.rows,
    '--ledger',
    tree.ledger,
    '--allow',
    tree.allow,
    '--enforced',
    tree.enforced,
    '--packages-root',
    tree.packages,
  ];
}

async function run(tree: Tree, extra: readonly string[] = []): Promise<Output> {
  logged = [];
  const code = await main([...flags(tree), ...extra], tree.tmp);
  return { code, text: logged.join('\n') };
}

/** Like `run`, but without `--ledger`, so the default (relative to the tree) applies. */
async function runWithDefaultLedger(tree: Tree): Promise<Output> {
  logged = [];
  const args = flags(tree);
  const at = args.indexOf('--ledger');
  const code = await main([...args.slice(0, at), ...args.slice(at + 2)], tree.tmp);
  return { code, text: logged.join('\n') };
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('behaviour-coverage', () => {
  it('[BC-01] all spec rows of an enforced package are covered', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01', 'B-a-02') },
      enforced: ['core'],
      specs: {
        'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\nit('[B-a-02] two', () => {});\n",
      },
    });
    const result = await run(tree);
    expect(result.code).toBe(0);
    expect(result.text).toContain('core: 2/2 spec rows covered');
  });

  it('[BC-02] an uncovered spec row of an enforced package fails', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01', 'B-a-02') },
      enforced: ['core'],
      specs: { 'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\n" },
    });
    const result = await run(tree);
    expect(result.code).toBe(1);
    expect(result.text).toContain('core');
    expect(result.text).toContain('B-a-02');
  });

  it('[BC-03] an uncovered row of a package that is not enforced is only pending', async () => {
    const tree = makeTree({ rows: { schedule: specRows('B-s-01') } });
    const result = await run(tree);
    expect(result.code).toBe(0);
    expect(result.text).toContain('schedule: 0/1 spec rows covered (pending)');
  });

  it('[BC-04] allow-listed rows count as accounted for', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01', 'B-a-02') },
      enforced: ['core'],
      allowed: ['B-a-02'],
      specs: { 'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\n" },
    });
    const result = await run(tree);
    expect(result.code).toBe(0);
    expect(result.text).toContain('1 allowed');
  });

  it('[BC-05] rows of kind open and na are reported but never required', async () => {
    const tree = makeTree({
      rows: {
        core: [
          { id: 'B-a-01', kind: 'spec' },
          { id: 'B-a-02', kind: 'open' },
          { id: 'B-a-03', kind: 'na' },
        ],
      },
      enforced: ['core'],
      specs: { 'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\n" },
    });
    const result = await run(tree, ['--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.text)).toMatchObject({
      packages: [{ name: 'core', open: 1, na: 1 }],
    });
  });

  it('[BC-06] out-of-scope row files are skipped', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01'), 'out-of-scope-wire-keyed': specRows('B-w-01') },
    });
    const result = await run(tree);
    expect(result.text).not.toContain('out-of-scope-wire-keyed');
  });

  it('[BC-07] a spec title with an id unknown to the ledger fails', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { 'core/test/a.spec.ts': "it('[B-does-not-exist] ghost', () => {});\n" },
    });
    const result = await run(tree);
    expect(result.code).toBe(1);
    expect(result.text).toContain('unknown ledger id B-does-not-exist');
  });

  it('[BC-08] an allow-list entry unknown to the ledger fails', async () => {
    const tree = makeTree({ rows: { core: specRows('B-a-01') }, allowed: ['B-missing'] });
    const result = await run(tree);
    expect(result.code).toBe(1);
  });

  it('[BC-09] a malformed row line is an error with its location', async () => {
    const tree = makeTree({ rows: { core: specRows('B-a-01') } });
    write(
      tree.rows,
      'core.jsonl',
      `${JSON.stringify({ id: 'B-a-01', kind: 'spec' })}\n{ not json\n`,
    );
    const result = await run(tree);
    expect(result.code).toBe(2);
    expect(result.text).toContain('rows/core.jsonl:2');
  });

  it('[BC-10] a missing rows folder skips coverage but still checks ids', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { 'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\n" },
    });
    rmSync(tree.rows, { recursive: true, force: true });
    const ok = await run(tree);
    expect(ok.code).toBe(0);
    expect(ok.text).toContain('rows not found');

    write(tree.packages, 'core/test/b.spec.ts', "it('[B-nope] ghost', () => {});\n");
    const bad = await run(tree);
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('unknown ledger id B-nope');
  });

  it('[BC-11] JSON output', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01') },
      enforced: ['core'],
      specs: { 'core/test/a.spec.ts': "it('[B-a-01] one', () => {});\n" },
    });
    const result = await run(tree, ['--json']);
    expect(result.code).toBe(0);
    const report: unknown = JSON.parse(result.text);
    expect(report).toEqual({
      packages: [
        {
          name: 'core',
          enforced: true,
          spec: 1,
          covered: 1,
          allowed: 0,
          uncovered: [],
          open: 0,
          na: 0,
        },
      ],
    });
  });

  it('[BC-12] id extraction', () => {
    expect(scanSpecIds("it('[B-Effect-coreconc01-01] runs', () => {}) // @B-x-01")).toEqual([
      'B-Effect-coreconc01-01',
    ]);
  });

  it('[BC-13] default ledger is the 2,152-row ledger', () => {
    expect(DEFAULT_LEDGER).toBe('docs/architecture/phase2/behaviour-ledger-all.jsonl');
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    const lines = readFileSync(path.join(repoRoot, DEFAULT_LEDGER), 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(2152);
  });

  it('[BC-14] an id only in the new ledger (B-scope-misc02-01) is accepted', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { 'core/test/a.spec.ts': "it('[B-scope-misc02-01] spawn', () => {});\n" },
    });
    write(tree.tmp, 'docs/architecture/phase2/behaviour-ledger.jsonl', jsonl(specRows('B-a-01')));
    write(
      tree.tmp,
      'docs/architecture/phase2/behaviour-ledger-all.jsonl',
      jsonl(specRows('B-a-01', 'B-scope-misc02-01')),
    );
    const result = await runWithDefaultLedger(tree);
    expect(result.text).not.toContain('unknown ledger id');
    expect(result.code).toBe(0);
  });

  it('[BC-15] an unknown id still fails with the default ledger', async () => {
    const tree = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { 'core/test/a.spec.ts': "it('[B-does-not-exist] ghost', () => {});\n" },
    });
    write(tree.tmp, 'docs/architecture/phase2/behaviour-ledger.jsonl', jsonl(specRows('B-a-01')));
    write(
      tree.tmp,
      'docs/architecture/phase2/behaviour-ledger-all.jsonl',
      jsonl(specRows('B-a-01', 'B-scope-misc02-01')),
    );
    const result = await runWithDefaultLedger(tree);
    expect(result.code).toBe(1);
    expect(result.text).toContain('unknown ledger id B-does-not-exist');
  });
});
