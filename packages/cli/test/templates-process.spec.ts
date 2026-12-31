import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const ID = 'airlocks/process.ts';
const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const PACKAGES_STYLE = Object.freeze({ importStyle: 'packages', extension: '.ts' } as const);
const ARGS = Object.freeze([
  '',
  'two words',
  '"double"',
  "'single'",
  '$HOME',
  '; exit 9',
  '&& echo injected',
  '*',
  'first\r\nsecond',
  'repeated',
  'repeated',
  'zażółć ☃',
  '--flag',
]);

const PROBE = String.raw`
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { CommandFailed, exec } from './airlocks/process.ts';

interface Streams {
  readonly stdout: string;
  readonly stderr: string;
}

export const typed: (file: string, args: readonly string[]) => Op<Streams, CommandFailed> = exec;

const STREAMS = [
  'process.stdout.write(JSON.stringify(process.argv.slice(1)) + "\\nlast line");',
  'process.stderr.write("warning: zażółć\\r\\nsecond\\n");',
].join('\n');
const EXIT = [
  'require("node:fs").appendFileSync(process.argv[1], "run\\n");',
  'process.stdout.write("useful output");',
  'process.stderr.write("broken: zażółć\\nsecond line\\n");',
  'process.exitCode = 23;',
].join('\n');
const MARK = 'require("node:fs").writeFileSync(process.argv[1], "started");';
const WAIT = [
  'const { renameSync, writeFileSync } = require("node:fs");',
  'const [pidFile, endFile] = process.argv.slice(1);',
  'const end = (text) => { writeFileSync(endFile, text); process.exit(0); };',
  'if (process.platform !== "win32") process.on("SIGTERM", () => setTimeout(end, 500, "terminated"));',
  'setTimeout(end, 20000, "watchdog");',
  'writeFileSync(pidFile + ".tmp", String(process.pid));',
  'renameSync(pidFile + ".tmp", pidFile);',
].join('\n');

function shape(result: Result<Streams, CommandFailed>) {
  if (result.kind === 'ok') return { kind: result.kind, value: result.value };
  if (result.kind !== 'failure') return { kind: result.kind };
  const { error } = result;
  const { cause } = error;
  return {
    kind: result.kind,
    name: error.name,
    typed: error instanceof CommandFailed,
    file: error.file,
    exitCode: error.exitCode,
    stderr: error.stderr,
    transient: error.transient,
    causeIsError: cause instanceof Error,
    causeCode: cause instanceof Error && 'code' in cause ? cause.code : undefined,
  };
}

function liveness(pid: number): unknown {
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (thrown) {
    return thrown instanceof Error && 'code' in thrown ? thrown.code : 'unknown';
  }
}

const mode = process.argv[2];
const folder = process.argv[3] ?? '';

async function streams() {
  return shape(await run(exec(process.execPath, ['-e', STREAMS, '--', ...__ARGS__])));
}

async function exit() {
  const marker = join(folder, 'runs');
  const result = shape(await run(exec(process.execPath, ['-e', EXIT, '--', marker])));
  return { result, runs: await readFile(marker, 'utf8') };
}

async function missing() {
  return shape(await run(exec(join(folder, 'missing program'), [])));
}

async function running() {
  const pidFile = join(folder, 'pid');
  const endFile = join(folder, 'end');
  const controller = new AbortController();
  const reason = new Error('stop the step');
  const pending = run(
    exec(process.execPath, ['-e', WAIT, '--', pidFile, endFile]),
    {},
    { signal: controller.signal },
  );
  const deadline = Date.now() + 10000;
  while (!existsSync(pidFile) && Date.now() < deadline) await delay(20);
  const pid = Number(await readFile(pidFile, 'utf8'));
  const before = liveness(pid);
  controller.abort(reason);
  const result = await pending;
  const after = liveness(pid);
  const ended = existsSync(endFile) ? await readFile(endFile, 'utf8') : null;
  const sameReason = result.kind === 'aborted' && result.reason === reason;
  return { before, kind: result.kind, sameReason, after, ended };
}

async function stopped() {
  const marker = join(folder, 'started');
  const controller = new AbortController();
  const reason = new Error('stopped before the start');
  controller.abort(reason);
  const result = await run(
    exec(process.execPath, ['-e', MARK, '--', marker]),
    {},
    { signal: controller.signal },
  );
  await delay(1500);
  const sameReason = result.kind === 'aborted' && result.reason === reason;
  return { kind: result.kind, sameReason, started: existsSync(marker) };
}

const modes = new Map<string, () => Promise<unknown>>([
  ['streams', streams],
  ['exit', exit],
  ['missing', missing],
  ['running', running],
  ['stopped', stopped],
]);
process.stdout.write(JSON.stringify(await modes.get(mode ?? '')?.()));
`.replace('__ARGS__', () => JSON.stringify(ARGS));

async function nodeProject(): Promise<string> {
  const dir = await makeProject({ 'probe.ts': PROBE, 'package.json': '{"type":"module"}' });
  await writeTree(dir, {
    'tsconfig.json': FIXTURE_TSCONFIG.replace('"types":[]', '"types":["node"]'),
  });
  await linkWorkspace(dir, ['core']);
  await mkdir(join(dir, 'node_modules', '@types'), { recursive: true });
  const types = dirname(createRequire(import.meta.url).resolve('@types/node/package.json'));
  await symlink(types, join(dir, 'node_modules', '@types', 'node'));
  return dir;
}

async function generate(dir: string) {
  return generateModules(await projectInfo(dir), ['probe.ts'], realPorts);
}

async function probed(mode: string) {
  const dir = await nodeProject();
  await generate(dir);
  const ran = runNode(['--conditions=@better-effect/source', join(dir, 'probe.ts'), mode, dir]);
  const output: unknown = ran.stdout === '' ? undefined : JSON.parse(ran.stdout);
  return { dir, ran: { status: ran.status, stderr: ran.stderr, output } };
}

const clean = (output: unknown) => ({ status: 0, stderr: '', output });

afterAll(cleanupProjects);

describe('the command recipe airlocks/process.ts', () => {
  it(
    '[R10-01] airlocks/process.ts is written for a file that imports it, compiles and keeps an edit',
    TIMEOUT,
    async () => {
      const dir = await nodeProject();
      expect(await generate(dir)).toStrictEqual([{ module: ID, path: ID, status: 'written' }]);
      expect(await readFileText(dir, ID)).toBe(
        `// better-effect template ${ID} ${CLI_VERSION}\n${TEMPLATES[ID].text(PACKAGES_STYLE)}`,
      );
      const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc');
      const checked = await realPorts.exec.run(
        process.execPath,
        [compiler, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      expect(checked.stdout + checked.stderr).toBe('');
      const edited = `${await readFileText(dir, ID)}export const edited = true;\n`;
      await writeTree(dir, { [ID]: edited });
      expect(await generate(dir)).toStrictEqual([{ module: ID, path: ID, status: 'present' }]);
      expect(await readFileText(dir, ID)).toBe(edited);
    },
  );

  it(
    '[R10-02] a command that succeeds returns both streams exactly and gets its arguments literally',
    TIMEOUT,
    async () => {
      const { ran } = await probed('streams');
      expect(ran).toStrictEqual(
        clean({
          kind: 'ok',
          value: {
            stdout: `${JSON.stringify(ARGS)}\nlast line`,
            stderr: 'warning: zażółć\r\nsecond\n',
          },
        }),
      );
    },
  );

  it(
    '[R10-03] a command that exits 23 runs once and fails with its file, status, stderr and cause',
    TIMEOUT,
    async () => {
      const { ran } = await probed('exit');
      expect(ran).toStrictEqual(
        clean({
          result: {
            kind: 'failure',
            name: 'CommandFailed',
            typed: true,
            file: process.execPath,
            exitCode: 23,
            stderr: 'broken: zażółć\nsecond line\n',
            transient: false,
            causeIsError: true,
            causeCode: 23,
          },
          runs: 'run\n',
        }),
      );
    },
  );

  it(
    '[R10-04] a missing executable fails with its file, a null status, empty stderr and ENOENT',
    TIMEOUT,
    async () => {
      const { dir, ran } = await probed('missing');
      expect(ran).toStrictEqual(
        clean({
          kind: 'failure',
          name: 'CommandFailed',
          typed: true,
          file: join(dir, 'missing program'),
          exitCode: null,
          stderr: '',
          transient: false,
          causeIsError: true,
          causeCode: 'ENOENT',
        }),
      );
    },
  );

  it(
    '[R10-05] an abort ends a running child and returns the reason after the child is reaped',
    TIMEOUT,
    async () => {
      const { ran } = await probed('running');
      expect(ran).toStrictEqual(
        clean({
          before: 'alive',
          kind: 'aborted',
          sameReason: true,
          after: 'ESRCH',
          ended: process.platform === 'win32' ? null : 'terminated',
        }),
      );
    },
  );

  it(
    '[R10-06] a run that is already aborted starts no child and keeps the reason',
    TIMEOUT,
    async () => {
      const { ran } = await probed('stopped');
      expect(ran).toStrictEqual(clean({ kind: 'aborted', sameReason: true, started: false }));
    },
  );

  it('[R10-07] the kit import style takes core names from the kit and keeps the Node imports', () => {
    const kit = TEMPLATES[ID].text({ importStyle: 'kit', extension: '.ts' });
    const imported = [...kit.matchAll(/from '([^']+)'/gu)].map((match) => match[1] ?? '');
    expect([...new Set(imported)].toSorted()).toStrictEqual([
      '@better-effect/kit',
      'node:child_process',
      'node:util',
    ]);
  });
});
