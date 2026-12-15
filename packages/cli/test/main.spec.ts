import { afterAll, describe, expect, it } from '@rstest/core';
import { EXIT_PRIORITY, ExitCode } from '../src/exit-codes.ts';
import { main, USAGE } from '../src/main.ts';
import { nodeIo } from '../src/airlocks/node.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

function capture(): { out: string[]; err: string[]; io: ReturnType<typeof nodeIo> } {
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    ...nodeIo('.'),
    out: (t: string) => void out.push(t),
    err: (t: string) => void err.push(t),
  };
  return { out, err, io };
}

describe('better-effect router', () => {
  it('--help exits 0 with usage', async () => {
    const c = capture();
    expect(await promiseOfOp(main(['--help'], c.io))).toBe(0);
    expect(c.out.join('')).toBe(USAGE);
  });

  it('unknown command exits 2', async () => {
    const c = capture();
    expect(await promiseOfOp(main(['frobnicate'], c.io))).toBe(2);
    expect(c.err.join('')).toContain('Unknown command: frobnicate');
    expect(c.err.join('')).toContain('Usage:');
  });

  it('no command exits 2', async () => {
    const c = capture();
    expect(await promiseOfOp(main([], c.io))).toBe(2);
    expect(c.err.join('')).toContain('Usage:');
  });

  it('every command is wired and rejects an unknown flag with exit 2', async () => {
    for (const command of ['upgrade', 'check']) {
      const c = capture();
      expect(await promiseOfOp(main([command, '--frobnicate'], c.io))).toBe(2);
      expect(c.err.join('')).toContain('--frobnicate');
    }
  });

  it(
    'check runs on the working directory',
    async () => {
      const dir = await makeProject({
        'package.json': '{"name":"plain","type":"module"}',
        'src/index.ts': 'export const one = 1;\n',
      });
      const c = capture();
      expect(await promiseOfOp(main(['check'], { ...c.io, cwd: dir }))).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    'upgrade prints a short summary on stdout',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const c = capture();
      const realExec = c.io.exec;
      const io = {
        ...c.io,
        cwd: dir,
        exec: {
          run: async (
            command: string,
            args: readonly string[],
            cwd: string,
            options?: { readonly maxBuffer?: number },
          ) =>
            args[0] === 'install'
              ? Promise.resolve({ code: 0, stdout: '', stderr: '' })
              : realExec.run(command, args, cwd, options),
        },
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      const code = await promiseOfOp(main(['upgrade', '--no-bench'], io));
      const lines = c.out
        .join('')
        .split('\n')
        .filter((line) => line.trim() !== '');
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.length).toBeLessThanOrEqual(5);
      const text = lines.join('\n');
      expect(text).toMatch(new RegExp(`exit code:? ${String(code)}`, 'i'));
      expect(text).toMatch(/exact \d+/);
      expect(text).toMatch(/inferred \d+/);
      expect(text).toMatch(/defaulted \d+/);
      expect(text).toMatch(/fallback \d+/);
      expect(text).toContain('be-migration/report.md');
      expect(text).not.toMatch(/exact 0 .*inferred 0 .*defaulted 0/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('exit codes match the doc', () => {
    expect(Object.values(ExitCode)).toStrictEqual([0, 1, 2, 3, 4, 6, 7]);
    expect(EXIT_PRIORITY).toStrictEqual([7, 2, 6, 3, 1, 4, 0]);
  });
});
