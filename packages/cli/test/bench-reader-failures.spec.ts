import { causeOf } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { series } from '../src/bench/stats.ts';
import { runTests } from '../src/bench/tests.ts';
import { parseExtendedDiagnostics } from '../src/bench/typecheck.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import type { ExecResult, Fs, Ports } from '../src/ports.ts';
import { realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const SIDE: Worktree = Object.freeze({ path: '/work/side', gitSha: 'abc123' });
const PACKAGE_PREFIX = 'cannot read /work/side/package.json: ';
const VITEST_MANIFEST = '{"scripts":{"test":"vitest run"}}';

interface Script {
  readonly readText: Fs['readText'];
  readonly outputs?: readonly ExecResult[];
}

function portsFor({ readText, outputs = [] }: Script): { ports: Ports; calls: string[] } {
  const calls: string[] = [];
  const ports: Ports = {
    ...realPorts,
    fs: { ...realPorts.fs, readText },
    exec: {
      run: async (_command, _args, cwd) => {
        const result = outputs[calls.length] ?? { code: 0, stdout: '', stderr: '' };
        calls.push(cwd);
        return await Promise.resolve(result);
      },
    },
  };
  return { ports, calls };
}

async function failureOf(ports: Ports, runs = 1): Promise<BenchError | undefined> {
  const result = await attempt(async () => await promiseOfOp(runTests(SIDE, runs, ports)));
  expect(result.kind === 'ok').toBe(false);
  const failure = result.kind === 'ok' ? undefined : causeOf(result);
  expect(failure).toBeInstanceOf(BenchError);
  return failure instanceof BenchError ? failure : undefined;
}

function readManifest(text: string): Fs['readText'] {
  return async () => await Promise.resolve(text);
}

describe('cli/bench-reader-failures', () => {
  it('[regression] a manifest read error includes its message', async () => {
    const { ports } = portsFor({
      readText: async () => await Promise.reject(new Error('disk gone')),
    });
    expect(await failureOf(ports)).toMatchObject({
      code: 'package/unreadable',
      exitCode: 2,
      message: `${PACKAGE_PREFIX}disk gone`,
    });
  });

  it('[regression] a plain string manifest rejection becomes the reason', async () => {
    const { ports } = portsFor({
      readText: async () => {
        const { promise, reject } = Promise.withResolvers<string>();
        reject('boom');
        return await promise;
      },
    });
    expect(await failureOf(ports)).toMatchObject({
      code: 'package/unreadable',
      exitCode: 2,
      message: `${PACKAGE_PREFIX}boom`,
    });
  });

  it('[regression] invalid manifest JSON is reported as an unreadable package', async () => {
    const { ports } = portsFor({ readText: readManifest('unreadable') });
    const error = await failureOf(ports);
    expect(error).toMatchObject({ code: 'package/unreadable', exitCode: 2 });
    expect(error?.message.startsWith(PACKAGE_PREFIX)).toBe(true);
  });

  it('[regression] a missing test script names its manifest', async () => {
    const { ports } = portsFor({ readText: readManifest('{"scripts":{}}') });
    expect(await failureOf(ports)).toMatchObject({
      code: 'script/missing',
      exitCode: 2,
      message: '/work/side/package.json has no `test` script',
    });
  });

  it('[regression] an unknown runner lists the known runners', async () => {
    const { ports } = portsFor({ readText: readManifest('{"scripts":{"test":"echo none"}}') });
    expect(await failureOf(ports)).toMatchObject({
      code: 'runner/unknown',
      exitCode: 2,
      message:
        'the test script `echo none` does not name a known runner (rstest, vitest, jest, node --test, mocha)',
    });
  });

  it('[regression] unreadable vitest output reports its exit code and trimmed stderr', async () => {
    const { ports } = portsFor({
      readText: readManifest(VITEST_MANIFEST),
      outputs: [{ code: 3, stdout: 'no braces here', stderr: '  warning: slow  ' }],
    });
    expect(await failureOf(ports)).toMatchObject({
      code: 'output/unreadable',
      exitCode: 7,
      message:
        'cannot read the vitest result (exit 3): no JSON object in the output; warning: slow',
    });
  });

  it('[regression] unreadable output includes at most 300 stderr characters', async () => {
    const prefix = '1234567890'.repeat(30);
    const { ports } = portsFor({
      readText: readManifest(VITEST_MANIFEST),
      outputs: [{ code: 3, stdout: 'no braces here', stderr: prefix + 'discard me'.repeat(5) }],
    });
    expect((await failureOf(ports))?.message).toBe(
      `cannot read the vitest result (exit 3): no JSON object in the output; ${prefix}`,
    );
  });

  it('[regression] a JSON array is rejected as a non-object vitest result', async () => {
    const { ports } = portsFor({
      readText: readManifest(VITEST_MANIFEST),
      outputs: [{ code: 0, stdout: '[1,2]', stderr: '' }],
    });
    expect((await failureOf(ports))?.message).toBe(
      'cannot read the vitest result (exit 0): the result is not a JSON object; ',
    );
  });

  it('[regression] plain node test output reports the absence of TAP lines', async () => {
    const { ports } = portsFor({
      readText: readManifest('{"scripts":{"test":"node --test"}}'),
      outputs: [{ code: 0, stdout: 'plain text', stderr: '' }],
    });
    expect((await failureOf(ports))?.message).toBe(
      'cannot read the node-test result (exit 0): no TAP lines in the output; ',
    );
  });

  it('[regression] invalid embedded JSON preserves the parser reason', async () => {
    const { ports } = portsFor({
      readText: readManifest(VITEST_MANIFEST),
      outputs: [{ code: 0, stdout: 'log {not json} end', stderr: '' }],
    });
    const error = await failureOf(ports);
    expect(error).toMatchObject({ code: 'output/unreadable', exitCode: 7 });
    expect(error?.message).toBe(
      "cannot read the vitest result (exit 0): Expected property name or '}' in JSON at position 1 (line 1 column 2); ",
    );
  });

  it('[regression] an unreadable second run prevents the third run', async () => {
    const { ports, calls } = portsFor({
      readText: readManifest(VITEST_MANIFEST),
      outputs: [
        { code: 0, stdout: '{"testResults":[]}', stderr: '' },
        { code: 0, stdout: 'plain text', stderr: '' },
        { code: 0, stdout: '{"testResults":[]}', stderr: '' },
      ],
    });
    expect(await failureOf(ports, 3)).toMatchObject({ code: 'output/unreadable' });
    expect(calls).toStrictEqual([SIDE.path, SIDE.path]);
  });

  it('[regression] an empty series throws a RangeError synchronously', () => {
    const empty = () => series([], 'ms');
    expect(empty).toThrow(RangeError);
    expect(empty).toThrow(/^series needs at least one value$/);
  });

  it('[regression] missing compiler diagnostics throws a BenchError synchronously', () => {
    const missing = () => parseExtendedDiagnostics('compiler output');
    expect(missing).toThrow(BenchError);
    expect(missing).toThrow(/^the compiler output has no --extendedDiagnostics block$/);
  });
});
