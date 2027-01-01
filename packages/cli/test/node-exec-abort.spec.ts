import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { causeOf, op, panic, unreachable } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { nodeExec, nodeFs, nodeGit } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { hasFields, isBoolean, isNumber, isStringList, readJSON } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import { cleanupProjects, makeProject, readFileText } from './support/project.ts';
import type { SignalExec, SignalGit, SignalOptions } from './support/signal-ports.ts';
import { FAKE_BASE, INSTALLED, fakeStages } from './support/upgrade-format.ts';

const CHILD_TIMEOUT_MS = 60_000;
const POLL_MS = 10;
const READY_POLLS = 3000;
const STOP = new Error('stop now');
const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';
const ORIGINAL_PATH = process.env['PATH'] ?? '';
const SOURCE = 'export const x = 1;\n';
const MIGRATED = 'export const x = 2;\n';

const SLOW_STOP = [
  "const { writeFileSync } = require('node:fs');",
  'const [, ready, done] = process.argv;',
  "process.on('SIGTERM', () => {",
  "  setTimeout(() => { writeFileSync(done, ''); process.exit(0); }, 300);",
  '});',
  'setInterval(() => undefined, 1000);',
  "writeFileSync(ready, '');",
].join('\n');

const signalExec: SignalExec = nodeExec;
const signalGit: SignalGit = nodeGit;

const folders: string[] = [];

afterEach(async () => {
  process.env['PATH'] = ORIGINAL_PATH;
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
  );
  await cleanupProjects();
});

async function scratch(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'be-abort-'));
  folders.push(folder);
  return folder;
}

async function useGit(folder: string, lines: readonly string[]): Promise<void> {
  await writeFile(join(folder, 'git'), ['#!/bin/sh', ...lines, ''].join('\n'), { mode: 0o755 });
  process.env['PATH'] = `${folder}${delimiter}${ORIGINAL_PATH}`;
}

async function waitingGit(): Promise<{ readonly folder: string; readonly ready: string }> {
  const folder = await scratch();
  const ready = join(folder, 'ready');
  await useGit(folder, [`: > '${ready}'`, 'exec sleep 2']);
  return { folder, ready };
}

async function appears(path: string): Promise<void> {
  return valueOfOp(
    op('appears')(async (ctx) => {
      for (let poll = 0; poll < READY_POLLS; poll += 1) {
        if (existsSync(path)) return;
        await ctx.sleep(POLL_MS, { signal: ctx.signal });
      }
      unreachable(`${path} did not appear`);
    }),
  );
}

async function endingOf(call: () => Promise<unknown>): Promise<unknown> {
  const result = await attempt(call);
  return result.kind === 'ok' ? { resolved: result.value } : causeOf(result);
}

type Call = (cwd: string, options: SignalOptions) => Promise<unknown>;

const execGit: Call = async (cwd, options) => signalExec.run('git', ['status'], cwd, options);
const isClean: Call = async (cwd, options) => signalGit.isClean(cwd, options);
const headSha: Call = async (cwd, options) => signalGit.headSha(cwd, options);

describe('nodeExec.run with a signal', () => {
  it(
    '[NEA-1] an abort rejects with the reason only after the child has exited',
    async () => {
      const folder = await scratch();
      const ready = join(folder, 'ready');
      const done = join(folder, 'done');
      const controller = cancellation();

      const running = endingOf(async () =>
        signalExec.run(process.execPath, ['-e', SLOW_STOP, ready, done], folder, {
          signal: controller.signal,
        }),
      );
      await appears(ready);
      controller.abort(STOP);
      const ending = await running;
      const exitedFirst = existsSync(done);

      expect(ending).toBe(STOP);
      expect(exitedFirst).toBe(true);
    },
    CHILD_TIMEOUT_MS,
  );

  it('[NEA-2] a signal that is already aborted rejects with the reason and starts nothing', async () => {
    const { folder, ready } = await waitingGit();

    const ending = await endingOf(async () => execGit(folder, { signal: AbortSignal.abort(STOP) }));

    expect(ending).toBe(STOP);
    expect(existsSync(ready)).toBe(false);
  });

  it(
    '[NEA-3] [regression] a live signal changes neither a non-zero exit nor a missing program',
    async () => {
      const folder = await scratch();
      const { signal } = cancellation();
      const script = "process.stdout.write('out'); process.stderr.write('err'); process.exit(5);";
      const failing = ['-e', script];

      const exited = await signalExec.run(process.execPath, failing, folder, { signal });
      const missing = await signalExec.run('be-no-such-command', [], folder, { signal });

      expect(exited).toStrictEqual({ code: 5, stdout: 'out', stderr: 'err' });
      expect(exited).toStrictEqual(await nodeExec.run(process.execPath, failing, folder));
      expect(missing.code).toBe(1);
      expect(missing).toStrictEqual(await nodeExec.run('be-no-such-command', [], folder));
    },
    CHILD_TIMEOUT_MS,
  );
});

describe('nodeGit with a signal', () => {
  for (const [id, name, call] of [
    ['NEA-4', 'isClean', isClean],
    ['NEA-5', 'headSha', headSha],
  ] as const) {
    it(
      `[${id}] an abort while git runs rejects ${name} with the reason`,
      async () => {
        const { folder, ready } = await waitingGit();
        const controller = cancellation();

        const running = endingOf(async () => call(folder, { signal: controller.signal }));
        await appears(ready);
        controller.abort(STOP);

        expect(await running).toBe(STOP);
      },
      CHILD_TIMEOUT_MS,
    );
  }
});

describe('the signal getter of a direct port call', () => {
  for (const [id, name, call] of [
    ['NEA-6', 'nodeExec.run', execGit],
    ['NEA-7', 'nodeGit.isClean', isClean],
    ['NEA-8', 'nodeGit.headSha', headSha],
  ] as const) {
    it(
      `[${id}] ${name} reads the signal once and obeys the one it read`,
      async () => {
        const { folder, ready } = await waitingGit();
        const controllers: Cancellation[] = [];
        const options: SignalOptions = {
          get signal(): AbortSignal {
            const next = cancellation();
            controllers.push(next);
            return next.signal;
          },
        };

        const running = endingOf(async () => call(folder, options));
        await appears(ready);
        controllers[0]?.abort(STOP);

        expect(await running).toBe(STOP);
        expect(controllers).toHaveLength(1);
      },
      CHILD_TIMEOUT_MS,
    );
  }

  for (const [id, name, call] of [
    ['NEA-9', 'nodeExec.run', execGit],
    ['NEA-10', 'nodeGit.isClean', isClean],
    ['NEA-11', 'nodeGit.headSha', headSha],
  ] as const) {
    it(
      `[${id}] ${name} rejects with the value that the getter throws and starts nothing`,
      async () => {
        const { folder, ready } = await waitingGit();
        const thrown = new Error('no signal here');
        const options: SignalOptions = {
          get signal(): AbortSignal {
            return panic(thrown);
          },
        };

        const ending = await endingOf(async () => call(folder, options));

        expect(ending).toBe(thrown);
        expect(existsSync(ready)).toBe(false);
      },
      CHILD_TIMEOUT_MS,
    );
  }
});

const isStored = hasFields({
  exitCode: isNumber,
  filesRewritten: isBoolean,
  notes: isStringList,
});

async function abortedCodemod(
  codemod: (project: string, flag: string, stop: () => void) => UpgradeStages['codemod'],
) {
  const folder = await scratch();
  const flag = join(folder, 'broken');
  await useGit(folder, [
    `if [ "$1" = status ] && [ -e '${flag}' ]; then exit 128; fi`,
    'if [ "$1" = rev-parse ]; then echo abc1234; fi',
  ]);
  const project = await makeProject({
    'package.json': JSON.stringify({ name: 'sample' }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'src/index.ts': SOURCE,
    'src/policies.ts': 'export const network = {} as const;\n',
  });
  const controller = cancellation();
  const ports: Ports = { exec: nodeExec, fs: nodeFs, git: nodeGit };
  const plain = fakeStages(
    [],
    { findings: 0 },
    { codemodChanged: [], generated: [], install: INSTALLED },
  );
  const stages = {
    ...plain,
    codemod: codemod(project, flag, () => {
      controller.abort(STOP);
    }),
  };
  const ending = await endingOf(async () =>
    valueOfOp(
      upgrade({ ...FAKE_BASE, cwd: project, stages }, ports, { signal: controller.signal }),
    ),
  );
  const text = await readFile(join(project, 'be-migration', 'upgrade.json'), 'utf8');
  return {
    ending,
    source: await readFileText(project, 'src/index.ts'),
    written: readJSON(text, isStored, 'upgrade.json'),
  };
}

describe('upgrade abort with the Node ports', () => {
  it(
    '[NEA-12] [regression] a git status that fails after the abort counts as rewritten files',
    async () => {
      const { ending, source, written } = await abortedCodemod(
        (project, flag, stop) => async (_options, ports) => {
          await ports.fs.writeText(join(project, 'src/index.ts'), MIGRATED);
          await writeFile(flag, '');
          stop();
          return panic(new Error('the codemod stopped'));
        },
      );

      expect(ending).toBe(STOP);
      expect(source).toBe(MIGRATED);
      expect(written.exitCode).toBe(ExitCode.INTERNAL);
      expect(written.filesRewritten).toBe(true);
      expect(written.notes).toContain(RESTORE_NOTE);
    },
    CHILD_TIMEOUT_MS,
  );

  it(
    '[NEA-13] [regression] a git status that succeeds with no output after the abort records no rewritten files',
    async () => {
      const { ending, source, written } = await abortedCodemod(
        (_project, _flag, stop) => async () => {
          stop();
          return Promise.resolve({
            passes: 0,
            changedFiles: [],
            residual: [],
            maxPassesReached: false,
            errors: [],
          });
        },
      );

      expect(ending).toBe(STOP);
      expect(source).toBe(SOURCE);
      expect(written.exitCode).toBe(ExitCode.INTERNAL);
      expect(written.filesRewritten).toBe(false);
    },
    CHILD_TIMEOUT_MS,
  );
});
