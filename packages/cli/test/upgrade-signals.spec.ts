import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { exitCodeOf } from '../src/main.ts';
import {
  cleanupProjects,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  realPorts,
} from './support/project.ts';
import { fixture, recordOf, stringsOf } from './support/upgrade-polish-main-fixtures.ts';

const MAIN_PATH = resolve(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const ORIGINAL_PATH = process.env['PATH'] ?? '';
const POLL = { interval: 20, timeout: 60_000 };
const STOP = new Error('stop');

interface Site {
  readonly dir: string;
  readonly tools: string;
}

interface Exit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

interface Ending extends Exit {
  readonly stdout: string;
  readonly stderr: string;
}

interface Running {
  readonly kill: (name: 'SIGINT' | 'SIGTERM') => void;
  readonly ended: Promise<Ending>;
  readonly exit: () => Exit | undefined;
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(async (cleanup) => cleanup()));
  await cleanupProjects();
});

async function site(): Promise<Site> {
  const dir = await fixture();
  const tools = await makeProject({});
  const scripts = {
    pnpm: [`: > '${tools}/installing'`, 'exec sleep 60'],
    git: [
      `PATH='${ORIGINAL_PATH}'`,
      'export PATH',
      `if [ "$1 $2" = 'worktree remove' ] && [ -e '${tools}/hold' ]; then`,
      `  : > '${tools}/removing'`,
      `  while [ -e '${tools}/hold' ] && [ ! -e '${tools}/release' ]; do sleep 0.05; done`,
      '  git "$@"',
      `  : > '${tools}/released'`,
      '  exit 0',
      'fi',
      `if [ "$1 $2" = 'worktree remove' ] && [ -e '${tools}/slow' ]; then`,
      `  : > '${tools}/removing'`,
      `  sleep "$(cat '${tools}/slow')"`,
      'fi',
      'exec git "$@"',
    ],
  };
  for (const [name, lines] of Object.entries(scripts)) {
    await writeFile(join(tools, name), ['#!/bin/sh', ...lines, ''].join('\n'), { mode: 0o755 });
  }
  return { dir, tools };
}

async function appears(path: string): Promise<void> {
  await expect.poll(() => existsSync(path), POLL).toBe(true);
}

function start({ dir, tools }: Site): Running {
  const child = spawn(process.execPath, [SOURCE_CONDITION, MAIN_PATH, 'upgrade'], {
    cwd: dir,
    env: { ...process.env, PATH: `${tools}${delimiter}${ORIGINAL_PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stdout: string[] = [];
  const stderr: string[] = [];
  child.stdout.on('data', (chunk) => stdout.push(String(chunk)));
  child.stderr.on('data', (chunk) => stderr.push(String(chunk)));
  const ended = Promise.withResolvers<Ending>();
  let exit: Exit | undefined;
  child.once('exit', (code, signal) => {
    exit = { code, signal };
  });
  cleanups.push(async () => {
    if (existsSync(join(tools, 'hold'))) {
      await writeFile(join(tools, 'release'), '');
      if (existsSync(join(tools, 'removing'))) await appears(join(tools, 'released'));
    }
    if (exit === undefined) child.kill('SIGKILL');
    await ended.promise;
  });
  child.once('close', (code, signal) => {
    ended.resolve({ code, signal, stdout: stdout.join(''), stderr: stderr.join('') });
  });
  return { ended: ended.promise, exit: () => exit, kill: (name) => void child.kill(name) };
}

async function worktreesOf(dir: string): Promise<number> {
  const listed = await realPorts.exec.run('git', ['worktree', 'list', '--porcelain'], dir);
  return listed.stdout.split('\n').filter((line) => line.startsWith('worktree ')).length;
}

describe('the upgrade command and process signals', () => {
  for (const [id, name, code] of [
    ['UPSG-1', 'SIGINT', 130],
    ['UPSG-2', 'SIGTERM', 143],
  ] as const) {
    it(
      `[${id}] ${name} removes the worktree, writes the record and exits with ${String(code)}`,
      async () => {
        const at = await site();
        const running = start(at);
        await appears(join(at.tools, 'installing'));
        expect(await worktreesOf(at.dir)).toBe(2);
        running.kill(name);
        const ending = await running.ended;
        expect(ending.code).toBe(code);
        expect(ending.stderr).not.toContain('internal error');
        expect(await worktreesOf(at.dir)).toBe(1);
        const record = await recordOf(at.dir);
        expect(record['exitCode']).toBe(ExitCode.INTERNAL);
        expect(
          stringsOf(record['notes']).filter((note) => note.startsWith('aborted: ')),
        ).toStrictEqual([`aborted: runMain: received ${name}`]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [id, second] of [
    ['UPSG-3', 'SIGTERM'],
    ['UPSG-7', 'SIGINT'],
  ] as const) {
    it(
      `[${id}] ${second} after SIGINT ends the process at once in the cleanup`,
      async () => {
        const at = await site();
        await writeFile(join(at.tools, 'hold'), '');
        const running = start(at);
        await appears(join(at.tools, 'installing'));
        running.kill('SIGINT');
        await appears(join(at.tools, 'removing'));
        running.kill(second);
        await expect.poll(running.exit, { interval: 10, timeout: 2_000 }).toStrictEqual({
          code: null,
          signal: second,
        });
        expect(existsSync(join(at.tools, 'release'))).toBe(false);
        expect(existsSync(join(at.dir, 'be-migration', 'upgrade.json'))).toBe(false);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[UPSG-8] a cleanup of more than 10 seconds still ends before the process does',
    async () => {
      const at = await site();
      await writeFile(join(at.tools, 'slow'), '12');
      const running = start(at);
      await appears(join(at.tools, 'installing'));
      running.kill('SIGINT');
      expect((await running.ended).code).toBe(130);
      expect(await worktreesOf(at.dir)).toBe(1);
      expect((await recordOf(at.dir))['exitCode']).toBe(ExitCode.INTERNAL);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPSG-4] [regression] a run without a signal keeps its output and its exit code',
    async () => {
      const at = await site();
      await writeFile(join(at.dir, 'src', 'extra.ts'), '');
      const ending = await start(at).ended;
      expect(ending.code).toBe(6);
      expect(
        ending.stdout.split('\n').filter((line) => line.startsWith('better-effect upgrade:')),
      ).toStrictEqual(['better-effect upgrade: exit code 6']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPSG-5] the entry registers both signals for upgrade alone',
    async () => {
      const dir = await makeProject({});
      const preload = join(dir, 'watch.mjs');
      await writeFile(
        preload,
        [
          "import { writeSync } from 'node:fs';",
          "process.on('newListener', (name) => {",
          "  if (name === 'SIGINT' || name === 'SIGTERM') writeSync(2, 'watch:' + name + '\\n');",
          '});',
          "process.on('exit', () => {",
          "  const left = process.listenerCount('SIGINT') + ':' + process.listenerCount('SIGTERM');",
          "  writeSync(2, 'left:' + left + '\\n');",
          '});',
        ].join('\n'),
      );
      for (const [args, code, listens] of [
        [['upgrade', '--frobnicate'], 2, true],
        [['check', '--frobnicate'], 2, false],
        [['--help'], 0, false],
        [['frobnicate'], 2, false],
        [[], 2, false],
        [[''], 2, false],
        [['upgrade-x'], 2, false],
        [['upgrade\r\n'], 2, false],
        [['check', 'upgrade'], 2, false],
        [['upgrade', 'upgrade'], 2, true],
        [['upgrade', '--report-dir', 'a b', '--frobnicate'], 2, true],
      ] as const) {
        const child = spawnSync(
          process.execPath,
          [SOURCE_CONDITION, '--import', preload, MAIN_PATH, ...args],
          { cwd: dir, encoding: 'utf8', timeout: 15_000 },
        );
        expect(child.status, args.join(' ')).toBe(code);
        expect(child.stderr.match(/watch:SIG(?:INT|TERM)/gu) ?? [], args.join(' ')).toStrictEqual(
          listens ? ['watch:SIGINT', 'watch:SIGTERM'] : [],
        );
        expect(child.stderr.match(/left:\d+:\d+/gu), args.join(' ')).toStrictEqual(['left:0:0']);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UPSG-6] exitCodeOf keeps an abort an abort and reports nothing', async () => {
    const controller = cancellation();
    const pending = Promise.withResolvers<number>();
    const reports: string[] = [];
    const target = exitCodeOf(pending.promise, (text) => void reports.push(text));
    const ending = run(target, {}, { signal: controller.signal });
    controller.abort(STOP);
    pending.reject(STOP);
    const result = await ending;
    expect(result.kind).toBe('aborted');
    expect(result.kind === 'aborted' && result.reason).toBe(STOP);
    expect(reports).toStrictEqual([]);
  });

  for (const [id, message] of [
    ['UPSG-9', 'stop'],
    ['UPSG-10', 'unrelated internal error'],
  ] as const) {
    it(`[${id}] a distinct rejection after abort still reports ${message}`, async () => {
      const controller = cancellation();
      const pending = Promise.withResolvers<number>();
      const reports: string[] = [];
      const target = exitCodeOf(pending.promise, (text) => void reports.push(text));
      const ending = run(target, {}, { signal: controller.signal });
      controller.abort(STOP);
      const error = new Error(message);
      pending.reject(error);
      expect(await ending).toStrictEqual({ kind: 'ok', value: ExitCode.INTERNAL });
      expect(reports).toStrictEqual([`better-effect: internal error: ${error.stack ?? message}\n`]);
    });
  }

  it('[UPSG-11] [regression] a fulfillment after abort keeps the code', async () => {
    const controller = cancellation();
    const pending = Promise.withResolvers<number>();
    const reports: string[] = [];
    const target = exitCodeOf(pending.promise, (text) => void reports.push(text));
    const ending = run(target, {}, { signal: controller.signal });
    controller.abort(STOP);
    pending.resolve(3);
    expect(await ending).toStrictEqual({ kind: 'ok', value: 3 });
    expect(reports).toStrictEqual([]);
  });
});
