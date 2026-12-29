import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseRows, scanSpecIDs } from '../src/index.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import {
  COVERAGE_ARGS,
  CORE_ROWS,
  DEFAULT_LEDGER,
  DEFAULT_PACKAGES_ROOT,
  DEFAULT_ROWS_DIR,
  DEMO,
  DEMO_SPEC,
  PENDING,
  commitAll,
  git,
  makeTree,
  registerBehaviourHooks,
  rowLines,
  run,
  specRows,
  titled,
  writeFiles,
} from './support/behaviour-tree.ts';

const DEMO_SPEC_PATH = `${DEFAULT_PACKAGES_ROOT}/${DEMO_SPEC}`;

registerBehaviourHooks();

async function reportIn(text: string): Promise<unknown> {
  return assertOk(await parseJson(text, 'the JSON report'));
}

function pendingTree(): string {
  return makeTree({
    rows: { core: specRows(DEMO, PENDING) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
  });
}

describe('behaviour-coverage', () => {
  it('[BC-01] a package with every spec row covered passes without a finding', async () => {
    const root = makeTree({
      rows: { core: specRows('B-a-01', 'B-a-02') },
      specs: { [DEMO_SPEC]: titled('B-a-01', 'B-a-02') },
    });
    const result = await run(root);
    expect(result.code).toBe(0);
    expect(result.text).toContain('core: 2/2 spec rows covered');
    expect(result.text).toContain('0 warnings in untouched packages, 0 findings in touched');
  });

  it('[BC-02] an uncovered spec row of an untouched package is a warning', async () => {
    const result = await run(pendingTree());
    expect(result.code).toBe(0);
    expect(result.text).toContain('core: 1/2 spec rows covered');
    expect(result.text).toContain(`warning: core: spec row ${PENDING} has no test`);
    expect(result.text).toContain('1 warnings in untouched packages, 0 findings in touched');
  });

  it('[BC-03] an uncovered spec row fails when a file of its package is touched', async () => {
    const root = pendingTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: `${titled(DEMO)}// edited\n` });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`core: spec row ${PENDING} has no test`);
    expect(result.text).not.toContain('warning: core');
    expect(result.text).toContain('0 warnings in untouched packages, 1 findings in touched');
  });

  it('[BC-04] a touch of the rows file of the package also fails', async () => {
    const root = pendingTree();
    writeFiles(root, { [CORE_ROWS]: `${rowLines(specRows(DEMO, PENDING))}\n` });
    expect((await run(root)).code).toBe(1);
  });

  it('[BC-05] a committed touch counts and a package that is not touched stays a warning', async () => {
    const root = makeTree({
      rows: { core: specRows(DEMO, PENDING), wire: specRows('B-wire-pending') },
      specs: { [DEMO_SPEC]: titled(DEMO) },
    });
    writeFiles(root, { [DEMO_SPEC_PATH]: `${titled(DEMO)}// edited\n` });
    commitAll(root, 'touch core');
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`core: spec row ${PENDING} has no test`);
    expect(result.text).toContain('warning: wire: spec row B-wire-pending has no test');
  });

  it('[BC-06] a mention of an id in a comment does not cover its row', async () => {
    const root = makeTree({
      rows: { core: specRows(DEMO) },
      specs: { [DEMO_SPEC]: `// [${DEMO}] only named here\n` },
    });
    const result = await run(root);
    expect(result.text).toContain(`warning: core: spec row ${DEMO} has no test`);
  });

  it('[BC-07] a spec title with an id unknown to the ledger fails', async () => {
    const root = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { [DEMO_SPEC]: "it('[B-does-not-exist] ghost', () => {});\n" },
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('unknown ledger id B-does-not-exist');
  });

  it('[BC-08] rows of kind open and na are reported but never required', async () => {
    const root = makeTree({
      rows: {
        core: [...specRows('B-a-01'), { id: 'B-a-02', kind: 'open' }, { id: 'B-a-03', kind: 'na' }],
      },
      specs: { [DEMO_SPEC]: titled('B-a-01') },
    });
    writeFiles(root, { [DEMO_SPEC_PATH]: `${titled('B-a-01')}// edited\n` });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(0);
    expect(await reportIn(result.text)).toMatchObject({
      packages: [{ name: 'core', open: 1, na: 1 }],
    });
  });

  it('[BC-09] a malformed row line is an error with its location', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    writeFiles(root, {
      [CORE_ROWS]: `${rowLines(specRows('B-a-01'))}{ not json\n`,
    });
    const result = await run(root);
    expect(result.code).toBe(2);
    expect(result.text).toContain(`${CORE_ROWS}:2`);
    const parsed = parseRows('{ not json\n', 'core.jsonl');
    const failure = parsed.kind === 'failure' ? parsed.error : undefined;
    expect([failure?.name, failure?.location, failure?.message]).toStrictEqual([
      'RowParseError',
      'core.jsonl:1',
      'core.jsonl:1: invalid JSON',
    ]);
  });

  it('[BC-10] a missing rows folder skips coverage but still checks ids', async () => {
    const root = makeTree({
      rows: { core: specRows('B-a-01') },
      specs: { [DEMO_SPEC]: titled('B-a-01') },
    });
    rmSync(path.join(root, DEFAULT_ROWS_DIR), { recursive: true, force: true });
    const ok = await run(root);
    expect(ok.code).toBe(0);
    expect(ok.text).toContain('rows not found');

    writeFiles(root, { [`${DEFAULT_PACKAGES_ROOT}/core/test/b.spec.ts`]: titled('B-nope') });
    const bad = await run(root);
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('unknown ledger id B-nope');
  });

  it('[BC-11] JSON output lists the packages, the warnings, the waiting rows and the failures', async () => {
    const result = await run(pendingTree(), ['--json']);
    expect(result.code).toBe(0);
    expect(await reportIn(result.text)).toEqual({
      packages: [{ name: 'core', spec: 2, covered: 1, uncovered: [PENDING], open: 0, na: 0 }],
      warnings: [`core: spec row ${PENDING} has no test titled [${PENDING}]`],
      waiting: [],
      failures: [],
    });
  });

  it('[BC-12] id extraction', () => {
    expect(scanSpecIDs("it('[B-Effect-coreconc01-01] runs', () => {}) // @B-x-01")).toEqual([
      'B-Effect-coreconc01-01',
    ]);
  });

  it('[BC-13][regression] default ledger is the 2,152-row ledger', () => {
    expect(DEFAULT_LEDGER).toBe('docs/specs/behaviour-ledger-all.jsonl');
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const lines = readFileSync(path.join(repoRoot, DEFAULT_LEDGER), 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(2152);
  });

  it('[BC-14] each location is a required argument: a run without one ends with exit 2', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    for (const flag of ['--rows', '--ledger', '--packages-root']) {
      const at = COVERAGE_ARGS.indexOf(flag);
      const args = [...COVERAGE_ARGS.slice(0, at), ...COVERAGE_ARGS.slice(at + 2)];
      const result = await run(root, [], args);
      expect(result.code).toBe(2);
      expect(result.text).toContain(`missing argument: ${flag}`);
    }
  });

  it('[BC-15] the allow and enforced lists are gone: their flags are unknown', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    for (const flag of ['--allow', '--enforced']) {
      const result = await run(root, [flag, 'list.json']);
      expect(result.code).toBe(2);
      expect(result.text).toContain(`Unknown option '${flag}'`);
    }
  });

  it('[BC-16] a ledger path that is a folder ends the run with exit 2 and the read error', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    const at = COVERAGE_ARGS.indexOf('--ledger');
    const args = [
      ...COVERAGE_ARGS.slice(0, at + 1),
      DEFAULT_ROWS_DIR,
      ...COVERAGE_ARGS.slice(at + 2),
    ];
    const result = await run(root, [], args);
    expect(result.code).toBe(2);
    expect(result.text).toContain('EISDIR');
  });

  it('[BC-17] a base that has no merge base ends the run with exit 2', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    git(root, 'switch', '-q', '--orphan', 'other');
    const result = await run(root);
    expect(result.code).toBe(2);
    expect(result.text).toContain('no merge base');
  });

  it('[BC-18] a touch of a file of the package outside src and test does not fail it', async () => {
    const root = pendingTree();
    writeFiles(root, { [`${DEFAULT_PACKAGES_ROOT}/core/project.json`]: '{}\n' });
    const result = await run(root);
    expect(result.code).toBe(0);
    expect(result.text).toContain(`warning: core: spec row ${PENDING} has no test`);
  });

  it('[BC-29] a flag with no value, a --json with a value and a plain path end the run with exit 2', async () => {
    const root = makeTree({ rows: { core: specRows('B-a-01') } });
    const cases = [
      { extra: ['--rows'], named: "Option '--rows" },
      { extra: ['--json=1'], named: "Option '--json'" },
      { extra: ['core'], named: "'core'" },
    ];
    for (const { extra, named } of cases) {
      const result = await run(root, extra);
      expect(result.code).toBe(2);
      expect(result.text).toMatch(/^BehaviourCoverageUsageError: /u);
      expect(result.text).toContain(named);
    }
  });
});
