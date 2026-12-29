import { afterAll, describe, expect, it } from '@rstest/core';
import { spawnSync } from 'node:child_process';
import { TEMPLATES } from '../src/generate.ts';
import type { Template } from '../src/generate.ts';
import {
  cleanupProjects,
  linkWorkspace,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { FAILURES_ID, FIXTURE_TIMEOUT_MS, tscPath } from './support/templates-sql-cases.ts';
import { generated } from './support/templates-sql-fixture.ts';

const MSSQL_ID = 'airlocks/mssql.ts';
const MSSQL_IMPORT = "import { mssql } from '../airlocks/mssql.ts';\nexport const used = mssql;\n";
const mssqlTemplate = (): Template | undefined =>
  Object.entries(TEMPLATES).find(([id]) => id === MSSQL_ID)?.[1];

afterAll(cleanupProjects);

describe('cli/templates-sql-mssql', () => {
  it('[SQ-18] importing airlocks/mssql.ts writes both SQL files in registry order', async () => {
    const { result } = await generated({ 'src/a.ts': MSSQL_IMPORT });
    expect(result.map(({ module, status }) => ({ module, status }))).toStrictEqual([
      { module: FAILURES_ID, status: 'written' },
      { module: MSSQL_ID, status: 'written' },
    ]);
  });

  it('[SQ-19] an existing sql-failures.ts or mssql.ts is never overwritten', async () => {
    const template = mssqlTemplate();
    expect(template).toBeDefined();
    if (template === undefined) return;
    const mineFailures = await generated({
      'src/a.ts': MSSQL_IMPORT,
      [FAILURES_ID]: '// keep failures\n',
    });
    expect(mineFailures.result.map(({ module, status }) => ({ module, status }))).toStrictEqual([
      { module: FAILURES_ID, status: 'present' },
      { module: MSSQL_ID, status: 'written' },
    ]);
    expect(await readFileText(mineFailures.dir, FAILURES_ID)).toBe('// keep failures\n');
    const mineMssql = await generated({ 'src/a.ts': MSSQL_IMPORT, [MSSQL_ID]: '// keep mssql\n' });
    expect(mineMssql.result.map(({ module, status }) => ({ module, status }))).toStrictEqual([
      { module: FAILURES_ID, status: 'written' },
      { module: MSSQL_ID, status: 'present' },
    ]);
    expect(await readFileText(mineMssql.dir, MSSQL_ID)).toBe('// keep mssql\n');
  });

  it('[SQ-20] each SQL Server template uses sql-failures and disables retry', () => {
    const template = mssqlTemplate();
    expect(template).toBeDefined();
    if (template === undefined) return;
    for (const importStyle of ['packages', 'kit'] as const) {
      for (const extension of ['.ts', '.js', ''] as const) {
        const text = template.text({ importStyle, extension });
        expect(text).toContain(`from './sql-failures${extension}'`);
        expect(text).toContain('retryOnError: false');
        expect(text).toContain('export const mssql');
      }
    }
  });

  it(
    '[SQ-21] generated mssql and sql-failures files type-check under strict',
    async () => {
      const template = mssqlTemplate();
      expect(template).toBeDefined();
      if (template === undefined) return;
      const { dir } = await generated({ 'src/a.ts': MSSQL_IMPORT });
      await linkWorkspace(dir, ['core']);
      const failures = await readFileText(dir, FAILURES_ID);
      const mssql = await readFileText(dir, MSSQL_ID);
      expect(failures).toContain('export function toDatabaseFailure');
      expect(mssql).toContain('export const mssql');
      const result = spawnSync(
        process.execPath,
        [
          tscPath,
          '--noEmit',
          '--strict',
          '--module',
          'NodeNext',
          '--moduleResolution',
          'NodeNext',
          MSSQL_ID,
        ],
        { cwd: dir, encoding: 'utf8' },
      );
      expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual(
        {
          status: 0,
          stdout: '',
          stderr: '',
        },
      );
    },
    FIXTURE_TIMEOUT_MS,
  );

  it('[SQ-49] the mssql airlock runs its operation once and returns the typed failure', async () => {
    const template = mssqlTemplate();
    expect(template).toBeDefined();
    if (template === undefined) return;
    const { dir } = await generated({ 'src/a.ts': MSSQL_IMPORT });
    await linkWorkspace(dir, ['core']);
    await writeTree(dir, {
      'probe.ts': [
        "import { run } from '@better-effect/core';",
        "import { mssql } from './airlocks/mssql.ts';",
        'let calls = 0;',
        'const outcome = await run(mssql(() => { calls += 1; return Promise.reject({ number: 1205 }); }), {}, { clock: { now: () => 0, sleep: async () => undefined }, random: () => 0 });',
        "process.stdout.write(outcome.kind === 'failure' ? `${outcome.error.name}:${calls}` : `success:${calls}`);",
      ].join('\n'),
    });
    const ran = await realPorts.exec.run(
      process.execPath,
      ['--conditions=@better-effect/source', 'probe.ts'],
      dir,
    );
    expect({ code: ran.code, stdout: ran.stdout, stderr: ran.stderr }).toStrictEqual({
      code: 0,
      stdout: 'Deadlock:1',
      stderr: '',
    });
  });
});
