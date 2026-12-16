import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  main,
  parseRows,
  scanSpecIds,
} from '../../../packages/tools/behaviour-coverage/src/index.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import { DEFAULT_LEDGER } from './support/behaviour-ratchet.ts';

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
const captured = useConsoleCapture();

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

async function outputOf(tree: Tree, args: readonly string[]): Promise<Output> {
  captured.lines.splice(0);
  const code = await main(args, tree.tmp);
  return { code, text: captured.lines.join('\n') };
}

async function run(tree: Tree, extra: readonly string[] = []): Promise<Output> {
  return await outputOf(tree, [...flags(tree), ...extra]);
}

async function runWithDefaultLedger(tree: Tree): Promise<Output> {
  const args = flags(tree);
  const at = args.indexOf('--ledger');
  return await outputOf(tree, [
    ...args.slice(0, at),
    '--ledger',
    DEFAULT_LEDGER,
    ...args.slice(at + 2),
  ]);
}

async function runWithout(tree: Tree, flag: string): Promise<Output> {
  const args = flags(tree);
  const at = args.indexOf(flag);
  return await outputOf(tree, [...args.slice(0, at), ...args.slice(at + 2)]);
}

async function reportIn(text: string): Promise<unknown> {
  return valueOf(await parseJson(text, 'the JSON report'));
}

afterEach(() => {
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
    expect(await reportIn(result.text)).toMatchObject({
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
    const parsed = parseRows('{ not json\n', 'core.jsonl');
    const failure = parsed.kind === 'failure' ? parsed.error : undefined;
    expect([failure?.name, failure?.location, failure?.message]).toStrictEqual([
      'RowParseError',
      'core.jsonl:1',
      'core.jsonl:1: invalid JSON',
    ]);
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
    const report = await reportIn(result.text);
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

  it('[BC-13][regression] default ledger is the 2,152-row ledger', () => {
    expect(DEFAULT_LEDGER).toBe('docs/specs/behaviour-ledger-all.jsonl');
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
    write(tree.tmp, 'docs/specs/behaviour-ledger.jsonl', jsonl(specRows('B-a-01')));
    write(
      tree.tmp,
      'docs/specs/behaviour-ledger-all.jsonl',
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
    write(tree.tmp, 'docs/specs/behaviour-ledger.jsonl', jsonl(specRows('B-a-01')));
    write(
      tree.tmp,
      'docs/specs/behaviour-ledger-all.jsonl',
      jsonl(specRows('B-a-01', 'B-scope-misc02-01')),
    );
    const result = await runWithDefaultLedger(tree);
    expect(result.code).toBe(1);
    expect(result.text).toContain('unknown ledger id B-does-not-exist');
  });

  it('[BC-18] each location is a required argument: a run without one ends with exit 2', async () => {
    const tree = makeTree({ rows: { core: specRows('B-a-01') } });
    for (const flag of ['--rows', '--ledger', '--allow', '--enforced', '--packages-root']) {
      const result = await runWithout(tree, flag);
      expect(result.code).toBe(2);
      expect(result.text).toContain(`missing argument: ${flag}`);
    }
  });

  it('[BC-16] a ledger path that is a folder ends the run with exit 2 and the read error', async () => {
    const tree = makeTree({ rows: { core: specRows('B-a-01') } });
    const result = await run({ ...tree, ledger: tree.rows });
    expect(result.code).toBe(2);
    expect(result.text).toContain('EISDIR');
  });

  it('[BC-17] an allow file with broken JSON ends the run with exit 2 and the parse error', async () => {
    const tree = makeTree({ rows: { core: specRows('B-a-01') } });
    write(tree.tmp, 'allow.json', '{ not json');
    const result = await run(tree);
    expect(result.code).toBe(2);
    expect(result.text).toContain('JSON');
  });
});
