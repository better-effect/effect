import { ok as assert } from 'node:assert/strict';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';
import type { Template } from '../src/generate.ts';
import { sqlTemplate } from '../src/templates/sql.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { policyFiles } from './support/policies.ts';
import {
  EXTENSIONS,
  FAILURES_ID,
  FIXTURE_TIMEOUT_MS,
  IMPORT_STYLES,
  NO_RETRY_TEXT,
  PACKAGES_STYLE,
  tscPath,
} from './support/templates-sql-cases.ts';
import { generated } from './support/templates-sql-fixture.ts';

const MSSQL_ID = 'airlocks/mssql.ts';
const IMPORT = "import { mssql } from '../airlocks/mssql.ts';\nexport const used = mssql;\n";
const MINE = '// mine\n';

const PROBE = `
import { run } from '@better-effect/core';
import { mssql } from './airlocks/mssql.ts';

declare const process: { stdout: { write(text: string): void } };

class RequestError extends Error {
  readonly code = 'EREQUEST';
  readonly number = 1205;
}
class ConnectionError extends Error {
  readonly code = 'ESOCKET';
}

async function attempts(error: Error) {
  let calls = 0;
  const outcome = await run(mssql(() => { calls += 1; return Promise.reject(error); }));
  return { calls, name: outcome.kind === 'failure' ? outcome.error.name : outcome.kind };
}

const lost = await attempts(new ConnectionError('lost'));
const deadlock = await attempts(new RequestError('deadlock victim'));
process.stdout.write(JSON.stringify([lost, deadlock]));
`;

const entry = (id: string, status: string) => ({ module: id, path: id, status });

function mssqlText(options: Parameters<Template['text']>[0]): string {
  const found = Object.entries(TEMPLATES).find(([id]) => id === MSSQL_ID)?.[1];
  assert(found !== undefined, `no template for ${MSSQL_ID}`);
  return found.text(options);
}

async function probeProject(): Promise<string> {
  const dir = await makeProject({
    ...policyFiles(),
    'package.json': '{"type":"module"}',
    'probe.ts': PROBE,
    [FAILURES_ID]: sqlTemplate('sql-failures').text(PACKAGES_STYLE),
    [MSSQL_ID]: mssqlText(PACKAGES_STYLE),
  });
  await linkWorkspace(dir, ['core']);
  return dir;
}

afterAll(cleanupProjects);

describe('cli/templates-sql-mssql', () => {
  it('[SQ-18] an import of airlocks/mssql.ts writes sql-failures.ts and airlocks/mssql.ts, in registry order', async () => {
    const { dir, result } = await generated({ 'src/a.ts': IMPORT });
    expect(result).toStrictEqual([entry(FAILURES_ID, 'written'), entry(MSSQL_ID, 'written')]);
    expect(await readFileText(dir, MSSQL_ID)).toBe(
      `// better-effect template ${MSSQL_ID} ${CLI_VERSION}\n${mssqlText(PACKAGES_STYLE)}`,
    );
  });

  it('[SQ-19] a file that is already there is never overwritten, whichever of the two it is', async () => {
    const failures = await generated({ 'src/a.ts': IMPORT, [FAILURES_ID]: MINE });
    expect(failures.result).toStrictEqual([
      entry(FAILURES_ID, 'present'),
      entry(MSSQL_ID, 'written'),
    ]);
    expect(await readFileText(failures.dir, FAILURES_ID)).toBe(MINE);
    const driver = await generated({ 'src/a.ts': IMPORT, [MSSQL_ID]: MINE });
    expect(driver.result).toStrictEqual([
      entry(FAILURES_ID, 'written'),
      entry(MSSQL_ID, 'present'),
    ]);
    expect(await readFileText(driver.dir, MSSQL_ID)).toBe(MINE);
  });

  it('[SQ-20] every text names sql-failures with the project extension and carries retryOnError: false', () => {
    for (const importStyle of IMPORT_STYLES) {
      for (const extension of EXTENSIONS) {
        const text = mssqlText({ importStyle, extension });
        expect(text).toContain(`from './sql-failures${extension}'`);
        expect(text).toContain(NO_RETRY_TEXT);
        expect(text).toContain('export const mssql: Airlock<DatabaseFailure>');
      }
    }
  });

  it(
    '[SQ-21] [regression] the generated files type-check under strict',
    async () => {
      const checked = await realPorts.exec.run(
        execPath,
        [tscPath, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
        await probeProject(),
      );
      expect(checked.stdout + checked.stderr).toBe('');
      expect(checked.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-49] [regression] the generated airlock runs a failing call once and returns the typed failure',
    async () => {
      const ran = await realPorts.exec.run(
        execPath,
        ['--conditions=@better-effect/source', 'probe.ts'],
        await probeProject(),
      );
      expect(ran.code, ran.stderr).toBe(0);
      expect(JSON.parse(ran.stdout)).toStrictEqual([
        { calls: 1, name: 'ConnectionFailed' },
        { calls: 1, name: 'Deadlock' },
      ]);
    },
    FIXTURE_TIMEOUT_MS,
  );
});
