import { basename, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop, tscCommand } from '../src/repair.ts';
import type { Exec, Ports } from '../src/ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { diagnostic, locate, scriptedTsc } from './support/repair-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

const FILE = 'src/a.ts';
const MESSAGE = 'scripted type error';
const BYTE_ORDER_MARK = '﻿';
const TSC_ENTRY = join('node_modules', 'typescript', 'bin', 'tsc');
const PRELUDE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { override readonly name = 'NotFound' as const; }",
];

const source = (...rows: readonly string[]): string => [...PRELUDE, ...rows, ''].join('\n');

const LOAD = [
  'export const load = (id: string) =>',
  "  op<{ errors: NotFound }>('load')(async ({ fail }) => fail(new NotFound(id)));",
];

const ERROR_SOURCE = source(
  ...LOAD,
  "export const main = op<{ errors: never }>('main')(async ({ use }) => use(load('x')));",
);

const DEP_SOURCE = source(
  'export const query = (sql: string) =>',
  "  op<{ deps: { db: { run(sql: string): string } } }>('query')(async ({ deps }) => deps.db.run(sql));",
  "export const main = op<{ deps: { log: object } }>('main')(async ({ use }) => use(query('select 1')));",
);

const DECLARED_SOURCE = source(
  ...LOAD,
  "export const main = op<{ errors: NotFound }>('main')(async ({ use }) => use(load('x')));",
);

const HELPER_SOURCE = source(
  "import type { OpContext } from '@better-effect/core';",
  ...LOAD,
  "export const helper = async (ctx: OpContext<never, {}>) => ctx.use(load('x'));",
);

const WAIT_UNTIL_SOURCE = source(
  'export const query = (sql: string) =>',
  "  op<{ deps: { db: { run(sql: string): string } } }>('query')(async ({ deps }) => deps.db.run(sql));",
  "export const main = op<{ deps: { log: object } }>('main')(async (ctx) => ctx.waitUntil(query('select 1')));",
);

const CHAIN_SOURCE = source(
  ...LOAD,
  "export const middle = op<{ errors: never }>('middle')(async ({ use }) => use(load('x')));",
  "export const main = op<{ errors: never }>('main')(async ({ use }) => use(middle));",
);

async function linkedProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  return dir;
}

const scripted = (file: string, text: string, needle: string, message: string = MESSAGE): Ports =>
  scriptedTsc([diagnostic(file, locate(text, needle), 2345, message), '']).ports;

async function repaired(text: string, ports: Ports) {
  const dir = await linkedProject({ [FILE]: text });
  const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
  return { result, text: await readFileText(dir, FILE) };
}

afterAll(cleanupProjects);

describe('repair reads undeclared uses from the analysis', () => {
  it(
    '[RA-01] a missing error is added from the analysis, whatever the message says',
    async () => {
      const done = await repaired(ERROR_SOURCE, scripted(FILE, ERROR_SOURCE, "load('x')));"));
      expect(done.text).toContain("op<{ errors: ErrorOf<ReturnType<typeof load>> }>('main')");
      expect(done.result.rounds).toBe(1);
      expect(done.result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-02] a missing dep is added from the analysis',
    async () => {
      const done = await repaired(DEP_SOURCE, scripted(FILE, DEP_SOURCE, "query('select 1')"));
      expect(done.text).toContain('Deps<ReturnType<typeof query>>');
      expect(done.result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-03] a message that names a failure writes nothing when no use lacks it',
    async () => {
      const message = `Argument of type 'Op<string, Ghost>' is not assignable to parameter of type '"use: error not declared: Ghost"'.`;
      const done = await repaired(
        DECLARED_SOURCE,
        scripted(FILE, DECLARED_SOURCE, "load('x')));", message),
      );
      expect(done.text).toBe(DECLARED_SOURCE);
      expect(done.result.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-04] the loop stops at maxRounds with the diagnostics left',
    async () => {
      const dir = await linkedProject({ [FILE]: CHAIN_SOURCE });
      const at = locate(CHAIN_SOURCE, "load('x')));");
      const { ports, calls } = scriptedTsc([diagnostic(FILE, at, 2345, MESSAGE)]);
      const result = await valueOfOp(repairLoop(await projectInfo(dir), ports, { maxRounds: 1 }));
      const text = await readFileText(dir, FILE);
      expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof load>> }>('middle')");
      expect(text).toContain("op<{ errors: never }>('main')");
      expect(result.rounds).toBe(1);
      expect(calls).toHaveLength(2);
      expect(result.remaining.map((left) => left.message)).toStrictEqual([MESSAGE]);
      expect(result.exitCode).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-05] [regression] a diagnostic in a file outside the program writes nothing',
    async () => {
      const outside = 'other/b.ts';
      const dir = await linkedProject({ [outside]: ERROR_SOURCE });
      const ports = scripted(outside, ERROR_SOURCE, "load('x')));");
      const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
      expect(await readFileText(dir, outside)).toBe(ERROR_SOURCE);
      expect(result.changedFiles).toStrictEqual([]);
      expect(result.exitCode).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-06] a file with a byte order mark keeps it',
    async () => {
      const marked = `${BYTE_ORDER_MARK}${ERROR_SOURCE}`;
      const done = await repaired(marked, scripted(FILE, ERROR_SOURCE, "load('x')));"));
      expect(done.text.startsWith(BYTE_ORDER_MARK)).toBe(true);
      expect(done.text).toContain('ErrorOf<ReturnType<typeof load>>');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-11] [regression] an undeclared use in a helper without an op writes nothing',
    async () => {
      const done = await repaired(HELPER_SOURCE, scripted(FILE, HELPER_SOURCE, "load('x'));"));
      expect(done.text).toBe(HELPER_SOURCE);
      expect(done.result.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RA-12] a missing dep of a sub-op in waitUntil is added from the analysis',
    async () => {
      const done = await repaired(
        WAIT_UNTIL_SOURCE,
        scripted(FILE, WAIT_UNTIL_SOURCE, "query('select 1')"),
      );
      expect(done.text).toContain('Deps<ReturnType<typeof query>>');
      expect(done.result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('repair finds and runs tsc', () => {
  it('[RA-07] tscCommand answers through a promise', async () => {
    const dir = await makeProject({});
    expect(tscCommand(dir)).toBeInstanceOf(Promise);
  });

  it("[RA-08] [regression] the project's own tsc is chosen before the compiler of the cli", async () => {
    const dir = await makeProject({
      'node_modules/typescript/package.json': '{"name":"typescript","version":"0.0.0"}',
      [TSC_ENTRY]: '',
    });
    const found = await Promise.resolve(tscCommand(dir));
    expect(found.command).toBe(process.execPath);
    expect(found.args[0]).toContain(join(basename(dir), TSC_ENTRY));
  });

  it('[RA-09] [regression] a project without typescript uses the compiler of the cli', async () => {
    const dir = await makeProject({});
    const found = await Promise.resolve(tscCommand(dir));
    expect(found.args[0]).toContain(join('typescript', 'bin', 'tsc'));
    expect(found.args[0]).not.toContain(basename(dir));
  });

  it('[RA-10] a tsc run that fails without a diagnostic rejects with a TscFailedError', async () => {
    const dir = await makeProject({ [FILE]: ERROR_SOURCE });
    const exec: Exec = {
      run: async () => Promise.resolve({ code: 127, stdout: '', stderr: 'spawn tsc ENOENT' }),
    };
    const project = await projectInfo(dir);
    await expect(repairLoop(project, { ...realPorts, exec })).rejects.toMatchObject({
      name: 'TscFailedError',
      message: 'tsc failed with exit code 127: spawn tsc ENOENT',
    });
  });
});
