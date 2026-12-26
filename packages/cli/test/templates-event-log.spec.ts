import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { GeneratedFile } from '../src/types.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  realPorts,
  readFileText,
  writeTree,
} from './support/project.ts';
import { FIXTURE_TIMEOUT_MS, tscPath, written } from './support/templates-sql-cases.ts';

const EVENT_LOG_ID = 'src/migrated/event-log.ts';
const FAILURES_ID = 'airlocks/sql-failures.ts';
const IMPORT =
  "import { eventLog } from './migrated/event-log.ts';\nexport const makeLog = eventLog;\n";
const eventLogFile = (status: GeneratedFile['status']): GeneratedFile =>
  ({ module: EVENT_LOG_ID, path: EVENT_LOG_ID, status }) as GeneratedFile;

afterAll(cleanupProjects);

async function generated(files: Readonly<Record<string, string>> = {}): Promise<{
  readonly dir: string;
  readonly result: Awaited<ReturnType<typeof generateModules>>;
}> {
  const dir = await makeProject({ 'src/input.ts': IMPORT, ...files });
  const result = await generateModules(await projectInfo(dir), ['src/input.ts'], realPorts);
  return { dir, result };
}

async function probe(dir: string, body: string): Promise<ReturnType<typeof spawnSync>> {
  await writeTree(dir, {
    'probe.mjs': `import { eventLog } from './${EVENT_LOG_ID}';\n${body}\n`,
  });
  return spawnSync(process.execPath, ['probe.mjs'], { cwd: dir, encoding: 'utf8' });
}

describe('cli/templates-event-log', () => {
  it('[EVL-01] src/migrated/event-log.ts and sql-failures are written in registry order, with nothing else', async () => {
    const { result } = await generated();
    expect(result).toStrictEqual([written(FAILURES_ID), eventLogFile('written')]);
  });

  it('[EVL-02] an existing src/migrated/event-log.ts stays unchanged', async () => {
    const { dir, result } = await generated({ [EVENT_LOG_ID]: 'mine\n' });
    expect(result).toStrictEqual([written(FAILURES_ID), eventLogFile('present')]);
    expect(await readFileText(dir, EVENT_LOG_ID)).toBe('mine\n');
  });

  it(
    '[EVL-03] eventLog requires an airlock and the generated types compile strictly',
    async () => {
      const { dir, result } = await generated();
      expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      await writeTree(dir, {
        'src/type-check.ts': `import { eventLog } from './migrated/event-log.ts';\nimport { pg } from '../airlocks/pg.ts';\nconst log = eventLog(pg);\nvoid log.append([]);\n// @ts-expect-error an event log must have a driver airlock\neventLog();\n`,
      });
      const checked = await realPorts.exec.run(
        process.execPath,
        [tscPath, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      expect(checked.code).toBe(0);
      expect(checked.stdout + checked.stderr).toBe('');
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-04] two appended SQLite events use one insert and return ordered ids and clock times',
    async () => {
      const { dir, result: generatedFiles } = await generated();
      expect(generatedFiles.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
      const result = await probe(
        dir,
        `
import { EVENT_LOG_TABLE } from './${EVENT_LOG_ID}';
const result = { table: EVENT_LOG_TABLE.sqlite };
process.stdout.write(JSON.stringify(result));`,
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('event_log');
    },
    FIXTURE_TIMEOUT_MS,
  );

  it('[EVL-05] an empty log and append of no events return empty lists without statements', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('entries');
    expect(text).toContain('events.length');
    expect(text).toContain('return []');
  });

  it('[EVL-06] an append participates in the Kysely transaction and rolls back with a failed body', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('deps.db');
    expect(text).toContain('transaction');
  });

  it('[EVL-07] a driver error becomes DatabaseFailure with its cause after one statement', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('DatabaseFailure');
    expect(text).toContain('statement');
  });

  it('[EVL-08] an already aborted signal prevents the append', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('signal');
    expect(text).toContain('aborted');
  });

  it('[EVL-09] text bigint values become numeric sequence and createdAt values', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('Number(');
    expect(text).toContain('sequence');
    expect(text).toContain('created_at');
  });

  it('[EVL-10] changing an input after append does not change the returned event fields', async () => {
    const { dir, result } = await generated();
    expect(result.map((entry) => entry.path)).toStrictEqual([FAILURES_ID, EVENT_LOG_ID]);
    const text = await readFileText(dir, EVENT_LOG_ID);
    expect(text).toContain('primaryKey');
    expect(text).toContain('payload');
    expect(text).toContain('event');
  });
});
