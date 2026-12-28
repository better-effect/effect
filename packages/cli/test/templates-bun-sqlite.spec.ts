import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { ImportStyle } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const SHIM_ID = 'src/migrated/bun-sqlite.ts';
const IMPORT =
  "import { forKysely } from './migrated/bun-sqlite.ts';\nexport const wrap = forKysely;\n";

const DOUBLE = `import { DatabaseSync } from 'node:sqlite';
import { forKysely } from './${SHIM_ID}';
const native = new DatabaseSync(':memory:');
native.exec('create table users (id integer primary key, email text unique, name text)');
const calls = [];
let returned;
let thrown;
const driver = {
  native,
  close() { this.native.close(); },
  prepare(sql) {
    const statement = this.native.prepare(sql);
    const record = (method, parameters) => {
      calls.push([method, parameters]);
      try { returned = statement[method](...parameters); }
      catch (error) { thrown = error; throw error; }
      return returned;
    };
    return {
      record,
      columnNames: statement.columns().map((column) => column.name),
      all(...parameters) { return this.record('all', parameters); },
      run(...parameters) { return this.record('run', parameters); },
      iterate(...parameters) { return this.record('iterate', parameters); },
    };
  },
};
const database = forKysely(driver);`;

afterAll(cleanupProjects);

async function writeShim(importStyle: ImportStyle = 'packages'): Promise<{
  readonly dir: string;
  readonly generated: Awaited<ReturnType<typeof generateModules>>;
}> {
  const dir = await makeProject({ 'src/input.ts': IMPORT });
  const info = await projectInfo(dir, { importStyle });
  const generated = await generateModules(info, ['src/input.ts'], realPorts);
  return { dir, generated };
}

async function probe(dir: string, body: string): Promise<ReturnType<typeof spawnSync>> {
  const source = [DOUBLE, body, 'process.stdout.write(JSON.stringify(result));'].join('\n');
  await writeTree(dir, { 'probe.mjs': source });
  return spawnSync(process.execPath, ['probe.mjs'], { cwd: dir, encoding: 'utf8' });
}

describe('cli/templates-bun-sqlite', () => {
  it('[BS-01] src/migrated/bun-sqlite.ts is written as one import-free text for both import styles', async () => {
    const packages = await writeShim('packages');
    const kit = await writeShim('kit');
    expect(packages.generated).toStrictEqual([
      { module: SHIM_ID, path: SHIM_ID, status: 'written' },
    ]);
    expect(kit.generated).toStrictEqual(packages.generated);
    const packagesText = await readFileText(packages.dir, SHIM_ID);
    expect(await readFileText(kit.dir, SHIM_ID)).toBe(packagesText);
    expect(packagesText).not.toMatch(/\bimport\b|\brequire\(/);
  });

  it('[BS-02] an existing bun sqlite shim stays unchanged', async () => {
    const dir = await makeProject({ 'src/input.ts': IMPORT, [SHIM_ID]: 'mine\n' });
    const generated = await generateModules(await projectInfo(dir), ['src/input.ts'], realPorts);
    expect(generated).toStrictEqual([{ module: SHIM_ID, path: SHIM_ID, status: 'present' }]);
    expect(await readFileText(dir, SHIM_ID)).toBe('mine\n');
  });

  it('[BS-03] a statement is a reader only when it returns columns, decided once at prepare', async () => {
    const { dir, generated } = await writeShim();
    expect(generated).toStrictEqual([{ module: SHIM_ID, path: SHIM_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const readers = [
  database.prepare('select id, email from users').reader,
  database.prepare('insert into users (email) values (?) returning id').reader,
  database.prepare('insert into users (email) values (?)').reader,
];
let prepares = 0;
let reads = 0;
const names = ['id'];
const counting = forKysely({
  close: () => {},
  prepare: () => {
    prepares += 1;
    return {
      get columnNames() { reads += 1; return names; },
      all: () => [],
      run: () => ({ changes: 0, lastInsertRowid: 0 }),
      iterate: () => [].values(),
    };
  },
});
const statement = counting.prepare('select id from users');
names.length = 0;
const kept = [statement.reader, statement.reader];
statement.all([]);
statement.run([]);
const result = { readers, kept, prepares, reads };`,
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(String(result.stdout))).toStrictEqual({
      readers: [true, true, false],
      kept: [true, true],
      prepares: 1,
      reads: 1,
    });
  });

  it('[BS-04] all, run and iterate pass the parameters as separate arguments and return the driver result', async () => {
    const { dir, generated } = await writeShim();
    expect(generated).toStrictEqual([{ module: SHIM_ID, path: SHIM_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const insert = database.prepare('insert into users (email, name) values (?, ?)');
const ran = insert.run(['ann@example.test', 'Ann']);
const sameRun = ran === returned;
const select = database.prepare('select email, name from users where email = ? and name = ?');
const rows = select.all(['ann@example.test', 'Ann']);
const sameAll = rows === returned;
const iterator = select.iterate(['ann@example.test', 'Ann']);
const sameIterate = iterator === returned;
const iterated = [...iterator];
const count = database.prepare('select count(*) as total from users').all([]);
database.prepare('delete from users where 0').run([]);
database.prepare('select 1 as one').iterate([]);
const result = { ran, rows, iterated, count, same: [sameRun, sameAll, sameIterate], calls };`,
    );
    const row = { email: 'ann@example.test', name: 'Ann' };
    const parameters = ['ann@example.test', 'Ann'];
    expect(result.status).toBe(0);
    expect(JSON.parse(String(result.stdout))).toStrictEqual({
      ran: { changes: 1, lastInsertRowid: 1 },
      rows: [row],
      iterated: [row],
      count: [{ total: 1 }],
      same: [true, true, true],
      calls: [
        ['run', parameters],
        ['all', parameters],
        ['iterate', parameters],
        ['all', []],
        ['run', []],
        ['iterate', []],
      ],
    });
  });

  it('[BS-05] a driver failure reaches the caller as the same error object and close closes the database', async () => {
    const { dir, generated } = await writeShim();
    expect(generated).toStrictEqual([{ module: SHIM_ID, path: SHIM_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const failure = new Error('driver failure');
const fail = () => { throw failure; };
const same = (run) => {
  try { run(); return false; }
  catch (error) { return error === failure; }
};
const failing = forKysely({
  close: () => {},
  prepare: () => ({ columnNames: [], all: fail, run: fail, iterate: fail }),
});
const statement = failing.prepare('select 1');
const unreadable = forKysely({
  close: () => {},
  prepare: () => ({ get columnNames() { return fail(); }, all: fail, run: fail, iterate: fail }),
});
const passed = {
  all: same(() => statement.all([])),
  run: same(() => statement.run([])),
  iterate: same(() => statement.iterate([])),
  prepare: same(() => forKysely({ close: () => {}, prepare: fail }).prepare('select 1')),
  columnNames: same(() => unreadable.prepare('select 1')),
  close: same(() => forKysely({ close: fail, prepare: fail }).close()),
};
const insert = database.prepare('insert into users (email) values (?)');
insert.run(['ann@example.test']);
let code;
let duplicate = false;
try { insert.run(['ann@example.test']); }
catch (error) {
  duplicate = error === thrown;
  code = error.errcode;
}
database.close();
let closed = false;
try { native.prepare('select 1'); }
catch { closed = true; }
const result = { passed, duplicate, code, closed };`,
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(String(result.stdout))).toStrictEqual({
      passed: {
        all: true,
        run: true,
        iterate: true,
        prepare: true,
        columnNames: true,
        close: true,
      },
      duplicate: true,
      code: 2067,
      closed: true,
    });
  });
});
