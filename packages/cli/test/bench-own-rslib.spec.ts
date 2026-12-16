import { causeOf } from '@better-effect/core';
import { access } from 'node:fs/promises';
import { describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { measureBundles, ownRslibScript } from '../src/bench/bundle.ts';
import { BenchError } from '../src/bench/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const ROOT = '/p';
const SIDE = { path: ROOT, gitSha: 'aaa111' };
const OUTPUT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(10);

async function failureOf(run: Promise<unknown>): Promise<BenchError | undefined> {
  const caught = await attempt(async () => run);
  if (caught.kind === 'ok') return undefined;
  const cause = causeOf(caught);
  return cause instanceof BenchError ? cause : undefined;
}

describe('bench bundling with the CLI rslib', () => {
  const OWN = '/cli/rslib.js';
  const entries = { app: 'src/app.ts' };

  it('[T-1282] a project without its own rslib is built with the CLI rslib', async () => {
    const world = fakeWorld({ files: { [`${ROOT}/dist/app.mjs`]: OUTPUT } });
    await promiseOfOp(measureBundles(SIDE, entries, world.ports, { rslibScript: OWN }));
    expect(world.execCalls).toHaveLength(2);
    for (const call of world.execCalls) {
      expect(call.command).toBe('node');
      expect(call.args.slice(0, 2)).toStrictEqual([OWN, 'build']);
      expect(call.args).toContain('-c');
    }
    expect(world.execCalls[0]?.args.at(-1)).toBe('rslib.be-bench.config.ts');
    expect(world.writes).toContain(`${ROOT}/rslib.be-bench.config.ts`);
  });

  it('[T-1282] a project with its own rslib keeps using it', async () => {
    const world = fakeWorld({
      files: {
        [`${ROOT}/node_modules/.bin/rslib`]: '',
        [`${ROOT}/rslib.config.ts`]: 'export default { output: { minify: true } };',
        [`${ROOT}/dist/app.mjs`]: OUTPUT,
      },
    });
    await promiseOfOp(measureBundles(SIDE, entries, world.ports, { rslibScript: OWN }));
    expect(world.execCalls[0]).toStrictEqual({
      command: 'pnpm',
      args: ['exec', 'rslib', 'build'],
      cwd: ROOT,
    });
  });

  it('[T-1282] a failed build with the CLI rslib is reported as build/failed', async () => {
    const world = fakeWorld({
      files: { [`${ROOT}/dist/app.mjs`]: OUTPUT },
      exec: () => ({ code: 1, stdout: '', stderr: 'boom' }),
    });
    const error = await failureOf(
      promiseOfOp(measureBundles(SIDE, entries, world.ports, { rslibScript: OWN })),
    );
    expect(error?.code).toBe('build/failed');
    expect(error?.exitCode).toBe(7);
    expect(error?.message).toBe('the build exited with code 1: boom');
  });

  it("[T-1282] the CLI's rslib script exists", async () => {
    await expect(access(ownRslibScript())).resolves.toBeUndefined();
  });
});
