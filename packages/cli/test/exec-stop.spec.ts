import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { causeOf, op, panic, unreachable } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { NodeProcessError } from '../src/airlocks/node.ts';
import { nodeExec, nodeFs, nodeGit } from '../src/node-host.ts';
import type { ExecOptions, Ports } from '../src/ports.ts';
import { abortablePorts } from '../src/upgrade/abort.ts';
import { valueOfOp } from './support/op-value.ts';

const CASE_TIMEOUT_MS = 60_000;
const SHORT_LIMIT_MS = 5000;
const LONG_LIMIT_MS = 50_000;
const POLL_MS = 10;
const READY_POLLS = 3000;
const STOP = new Error('stop now');

const HANG = [
  "const { writeFileSync } = require('node:fs');",
  "process.on('SIGTERM', () => undefined);",
  "writeFileSync('pid', String(process.pid));",
  "process.stdout.write('started');",
  'setTimeout(() => process.exit(0), 20_000);',
].join('\n');

const SLOW_STOP = [
  "const { writeFileSync } = require('node:fs');",
  "process.on('SIGTERM', () => {",
  "  setTimeout(() => { writeFileSync('done', ''); process.exit(0); }, 300);",
  '});',
  'setTimeout(() => process.exit(0), 20_000);',
  "writeFileSync('ready', '');",
].join('\n');

const FLOOD = [
  "const { writeFileSync } = require('node:fs');",
  "process.on('SIGTERM', () => undefined);",
  "writeFileSync('pid', String(process.pid));",
  "process.stdout.write('x'.repeat(4096));",
  "setTimeout(() => { writeFileSync('done', ''); process.exit(0); }, 5000);",
].join('\n');

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function scratch(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'be-exec-stop-'));
  folders.push(folder);
  return folder;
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

const runScript = async (script: string, folder: string, options: ExecOptions) =>
  nodeExec.run(process.execPath, ['-e', script], folder, options);

const pidIn = async (folder: string): Promise<number> =>
  Number(await readFile(join(folder, 'pid'), 'utf8'));

const upgradePorts = (seen: (ExecOptions | undefined)[], signal: AbortSignal): Ports => {
  const exec = {
    run: async (_command: string, _args: readonly string[], _cwd: string, given?: ExecOptions) => {
      seen.push(given);
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
  return abortablePorts({ exec, fs: nodeFs, git: nodeGit }, signal);
};

describe('nodeExec.run with a timeout', () => {
  it(
    '[EXS-01] a child that ignores SIGTERM is killed after the timeout and the result says so',
    async () => {
      const folder = await scratch();

      const result = await runScript(HANG, folder, { timeout: SHORT_LIMIT_MS });
      const pid = await pidIn(folder);

      expect(result).toStrictEqual({ code: 1, stdout: 'started', stderr: '', stopped: 'timeout' });
      expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[EXS-15] the timeout kills the child of a call whose signal does not abort',
    async () => {
      const folder = await scratch();
      const { signal } = cancellation();

      const result = await runScript(HANG, folder, { signal, timeout: SHORT_LIMIT_MS });
      const pid = await pidIn(folder);

      expect(result).toStrictEqual({ code: 1, stdout: 'started', stderr: '', stopped: 'timeout' });
      expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[EXS-04] [regression] a child that ends inside its limits has no stopped',
    async () => {
      const { signal } = cancellation();
      const script = "process.stdout.write('out'); process.exit(3);";

      const result = await runScript(script, await scratch(), { signal, timeout: LONG_LIMIT_MS });

      expect(result).toStrictEqual({ code: 3, stdout: 'out', stderr: '' });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[EXS-05] [regression] a child that prints more than maxBuffer has no stopped',
    async () => {
      const result = await runScript("process.stdout.write('x'.repeat(4096));", await scratch(), {
        maxBuffer: 1024,
        timeout: LONG_LIMIT_MS,
      });

      expect(result).toStrictEqual({ code: 1, stdout: 'x'.repeat(1024), stderr: '' });
    },
    CASE_TIMEOUT_MS,
  );

  it('[EXS-06] a negative timeout rejects with a NodeProcessError that keeps the Node error', async () => {
    const folder = await scratch();

    const ending = await endingOf(async () => runScript('', folder, { timeout: -1 }));

    expect(ending).toBeInstanceOf(NodeProcessError);
    expect(ending).toHaveProperty('cause.code', 'ERR_OUT_OF_RANGE');
  });

  it(
    '[EXS-07] [regression] an abort before the timeout lets the child finish its SIGTERM handler',
    async () => {
      const folder = await scratch();
      const controller = cancellation();

      const running = endingOf(async () =>
        runScript(SLOW_STOP, folder, { signal: controller.signal, timeout: LONG_LIMIT_MS }),
      );
      await appears(join(folder, 'ready'));
      controller.abort(STOP);

      expect(await running).toBe(STOP);
      expect(existsSync(join(folder, 'done'))).toBe(true);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[EXS-08] [regression] a timeout of 0 is no limit',
    async () => {
      const script = "setTimeout(() => process.stdout.write('late'), 200);";

      const result = await runScript(script, await scratch(), { timeout: 0 });

      expect(result).toStrictEqual({ code: 0, stdout: 'late', stderr: '' });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[EXS-14] a maxBuffer stop of a call with a timeout kills a child that ignores SIGTERM',
    async () => {
      const folder = await scratch();

      const result = await runScript(FLOOD, folder, { maxBuffer: 1024, timeout: LONG_LIMIT_MS });

      expect(result).toStrictEqual({ code: 1, stdout: 'x'.repeat(1024), stderr: '' });
      expect(existsSync(join(folder, 'done'))).toBe(false);
      const pid = await pidIn(folder);
      expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    },
    CASE_TIMEOUT_MS,
  );
});

describe('the timeout of a direct and of a wrapped port call', () => {
  it(
    '[EXS-09] nodeExec.run reads the timeout once',
    async () => {
      const limits = [LONG_LIMIT_MS, -1];
      const options: ExecOptions = {
        get timeout(): number {
          return limits.shift() ?? -1;
        },
      };

      const result = await runScript('', await scratch(), options);

      expect(result).toStrictEqual({ code: 0, stdout: '', stderr: '' });
      expect(limits).toStrictEqual([-1]);
    },
    CASE_TIMEOUT_MS,
  );

  it('[EXS-10] nodeExec.run rejects with the value that the timeout getter throws', async () => {
    const folder = await scratch();
    const thrown = new Error('no timeout here');
    const options: ExecOptions = {
      get timeout(): number {
        return panic(thrown);
      },
    };
    const script = "require('node:fs').writeFileSync('launched', '');";

    expect(await endingOf(async () => runScript(script, folder, options))).toBe(thrown);
    expect(existsSync(join(folder, 'launched'))).toBe(false);
  });

  it('[EXS-11] the ports of an upgrade pass the timeout on', async () => {
    const seen: (ExecOptions | undefined)[] = [];
    const { signal } = cancellation();
    const ports = upgradePorts(seen, signal);

    await ports.exec.run('tsc', [], '.', { maxBuffer: 1024, timeout: LONG_LIMIT_MS });

    expect(seen).toStrictEqual([{ maxBuffer: 1024, timeout: LONG_LIMIT_MS, signal }]);
  });

  it('[EXS-12] the ports of an upgrade read the timeout once', async () => {
    const seen: (ExecOptions | undefined)[] = [];
    const { signal } = cancellation();
    const limits = [LONG_LIMIT_MS, -1];
    const options: ExecOptions = {
      get timeout(): number {
        return limits.shift() ?? -1;
      },
    };

    await upgradePorts(seen, signal).exec.run('tsc', [], '.', options);

    expect(seen).toStrictEqual([{ timeout: LONG_LIMIT_MS, signal }]);
    expect(limits).toStrictEqual([-1]);
  });

  it('[EXS-13] a timeout getter that throws stops an upgrade port call before the inner port', async () => {
    const seen: (ExecOptions | undefined)[] = [];
    const { signal } = cancellation();
    const ports = upgradePorts(seen, signal);
    const thrown = new Error('no timeout here');
    const options: ExecOptions = {
      get timeout(): number {
        return panic(thrown);
      },
    };

    expect(await endingOf(async () => ports.exec.run('tsc', [], '.', options))).toBe(thrown);
    expect(seen).toStrictEqual([]);
  });
});
