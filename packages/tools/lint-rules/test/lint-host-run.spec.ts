import { tmpdir } from 'node:os';
import { execPath } from 'node:process';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { hostRunProblems, runLintHost } from '../src/lint-host-run.ts';
import type {
  HostAttempt,
  HostCommand,
  HostExpectation,
  HostRunResult,
  SpawnHost,
} from '../src/lint-host-run.ts';

const LABEL = 'rslint tools/lint-fixtures/clean';
const COMMAND: HostCommand = {
  bin: 'rslint',
  args: ['--format', 'jsonline'],
  cwd: '.',
  label: LABEL,
};
const FINDING = '{"ruleName":"no-restricted-syntax","filePath":"export-all.ts"}';
const COLOURED = '\u001b[31mFailed\u001b[39m to parse config x.json';

const attempt = (fields: Partial<HostAttempt> = {}): HostAttempt => ({
  status: 0,
  signal: null,
  errorCode: undefined,
  stdout: '',
  stderr: '',
  ...fields,
});

const killed = (signal: string, stderr = ''): HostAttempt =>
  attempt({ status: null, signal, stderr });

const unspawned = (errorCode: string, signal: string | null = null): HostAttempt =>
  attempt({ status: null, signal, errorCode });

const finished = (fields: Partial<HostRunResult> = {}): HostRunResult => ({
  ...attempt(),
  attempts: 1,
  crash: undefined,
  ...fields,
});

const retried = (crash: string, stderr: string): string =>
  `lint-host: ${LABEL} crashed (${crash}), retrying once. stderr: ${stderr}`;

const givenUp = (crash: string, stderr: string): string =>
  `lint-host: ${LABEL} crashed again (${crash}), not retrying. stderr: ${stderr}`;

const fakeSpawner = (
  attempts: readonly HostAttempt[],
): { readonly spawn: SpawnHost; readonly calls: readonly HostCommand[] } => {
  const calls: HostCommand[] = [];
  const spawn: SpawnHost = (command) => {
    calls.push(command);
    return attempts[calls.length - 1] ?? unreachable('no scripted attempt is left');
  };
  return { spawn, calls };
};

const runWith = (
  ...attempts: readonly HostAttempt[]
): {
  readonly result: HostRunResult;
  readonly calls: number;
  readonly lines: readonly string[];
} => {
  const fake = fakeSpawner(attempts);
  const lines: string[] = [];
  const result = runLintHost(COMMAND, {
    spawn: fake.spawn,
    log: (line) => {
      lines.push(line);
    },
  });
  return { result, calls: fake.calls.length, lines };
};

const runNode = (code: string): { readonly result: HostRunResult; readonly lines: number } => {
  const lines: string[] = [];
  const result = runLintHost(
    { bin: execPath, args: ['-e', code], cwd: tmpdir(), label: LABEL },
    {
      log: (line) => {
        lines.push(line);
      },
    },
  );
  return { result, lines: lines.length };
};

describe('lint host runner', () => {
  it('[LR-01] a clean exit runs once and logs nothing', () => {
    const { result, calls, lines } = runWith(attempt());
    expect(result).toMatchObject({ status: 0, attempts: 1, crash: undefined });
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-02] findings with exit status 1 are returned from the first run', () => {
    const { result, calls, lines } = runWith(attempt({ status: 1, stdout: FINDING }));
    expect(result).toMatchObject({ status: 1, stdout: FINDING, attempts: 1, crash: undefined });
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-03] a native crash is retried once and the retry is logged', () => {
    const { result, calls, lines } = runWith(killed('SIGSEGV', 'boom'), attempt());
    expect(result).toMatchObject({ status: 0, attempts: 2, crash: undefined });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([retried('signal SIGSEGV', 'boom')]);
  });

  it('[LR-04] a second crash is returned with its signal and no third run', () => {
    const { result, calls, lines } = runWith(
      killed('SIGKILL'),
      killed('SIGKILL'),
      killed('SIGKILL'),
    );
    expect(result).toMatchObject({
      status: null,
      signal: 'SIGKILL',
      attempts: 2,
      crash: 'signal SIGKILL',
    });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([
      retried('signal SIGKILL', '(empty)'),
      givenUp('signal SIGKILL', '(empty)'),
    ]);
  });

  it('[LR-05] a spawn that fails for lack of processes is retried once', () => {
    const { result, calls, lines } = runWith(unspawned('EAGAIN'), attempt());
    expect(result).toMatchObject({ status: 0, attempts: 2, crash: undefined });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([retried('spawn EAGAIN', '(empty)')]);
  });

  it('[LR-06] a missing binary is not retried', () => {
    const { result, calls, lines } = runWith(unspawned('ENOENT'));
    expect(result).toMatchObject({ status: null, attempts: 1, crash: 'spawn ENOENT' });
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-07] an output overflow is named by its error code and not retried', () => {
    const { result, calls, lines } = runWith(unspawned('ENOBUFS', 'SIGTERM'));
    expect(result.crash).toBe('spawn ENOBUFS');
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-08] the retry line carries only the end of a long error output', () => {
    const kept = 'b'.repeat(500);
    const { lines } = runWith(killed('SIGSEGV', `${'a'.repeat(100)}${kept}`), attempt());
    expect(lines).toStrictEqual([retried('signal SIGSEGV', kept)]);
  });

  it('[LR-09] the default spawner reports a killed child after one retry', () => {
    const { result, lines } = runNode("process.kill(process.pid, 'SIGKILL')");
    expect(result).toMatchObject({
      status: null,
      signal: 'SIGKILL',
      attempts: 2,
      crash: 'signal SIGKILL',
    });
    expect(lines).toBe(2);
  });

  it('[LR-10] the default spawner keeps a real non-zero exit and its stdout', () => {
    const { result, lines } = runNode("process.stdout.write('ok'); process.exit(3)");
    expect(result).toMatchObject({ status: 3, stdout: 'ok', attempts: 1, crash: undefined });
    expect(lines).toBe(0);
  });

  it('[LR-11] a retry that exits non-zero keeps that exit', () => {
    const { result, calls, lines } = runWith(
      killed('SIGSEGV'),
      attempt({ status: 2, stdout: 'findings' }),
    );
    expect(result).toMatchObject({ status: 2, stdout: 'findings', attempts: 2, crash: undefined });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([retried('signal SIGSEGV', '(empty)')]);
  });

  it('[LR-12] SIGTERM is not retried', () => {
    const { result, calls, lines } = runWith(killed('SIGTERM'));
    expect(result).toMatchObject({
      status: null,
      signal: 'SIGTERM',
      attempts: 1,
      crash: 'signal SIGTERM',
    });
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-13] SIGINT is not retried', () => {
    const { result, calls, lines } = runWith(killed('SIGINT'));
    expect(result.crash).toBe('signal SIGINT');
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-14] an error code wins over a retryable signal', () => {
    const { result, calls, lines } = runWith(unspawned('ENOENT', 'SIGKILL'));
    expect(result.crash).toBe('spawn ENOENT');
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it('[LR-15] a missing status without signal or error code is not retried', () => {
    const { result, calls, lines } = runWith(attempt({ status: null }));
    expect(result.crash).toBe('no exit status');
    expect([calls, lines]).toStrictEqual([1, []]);
  });

  it.each([
    ['[LR-31]', 'signal SIGBUS', killed('SIGBUS')],
    ['[LR-32]', 'signal SIGABRT', killed('SIGABRT')],
    ['[LR-33]', 'spawn ENOMEM', unspawned('ENOMEM')],
  ] as const)('%s [regression] %s is retried once and logged', (_id, crash, first) => {
    const { result, calls, lines } = runWith(first, attempt());
    expect(result).toMatchObject({ status: 0, attempts: 2, crash: undefined });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([retried(crash, '(empty)')]);
  });
});

describe('host run verdicts', () => {
  it('[LR-16] a completed run with the expected status has no problems', () => {
    expect(hostRunProblems(finished(), { status: 0 })).toStrictEqual([]);
    expect(hostRunProblems(finished({ status: 1, attempts: 2 }), { status: 1 })).toStrictEqual([]);
  });

  it('[LR-17] a wrong or missing exit status is a problem', () => {
    expect(hostRunProblems(finished({ status: 137 }), { status: 1 })).toStrictEqual([
      'exit status 137, expected 1',
    ]);
    const crashed = finished({ status: null, crash: 'signal SIGKILL' });
    expect(hostRunProblems(crashed, { status: 0 })).toStrictEqual([
      'crashed: signal SIGKILL',
      'exit status none, expected 0',
    ]);
  });

  it('[LR-18] a required attempt count is checked', () => {
    const twice = finished({ status: 1, attempts: 2 });
    expect(hostRunProblems(twice, { status: 1, attempts: 1 })).toStrictEqual([
      'attempts 2, expected 1',
    ]);
  });

  it('[LR-19] a diagnostic matches either stream after colour codes are removed', () => {
    const expected: HostExpectation = { status: 1, diagnostic: /Failed to parse config/ };
    expect(hostRunProblems(finished({ status: 1, stdout: COLOURED }), expected)).toStrictEqual([]);
    expect(hostRunProblems(finished({ status: 1, stderr: COLOURED }), expected)).toStrictEqual([]);
  });

  it('[LR-20] a missing diagnostic shows the end of the output', () => {
    const expected: HostExpectation = { status: 1, diagnostic: /not there/ };
    const end = 'x'.repeat(300);
    expect(hostRunProblems(finished({ status: 1, stdout: `head${end}` }), expected)).toStrictEqual([
      `output does not match /not there/: ${end}`,
    ]);
    expect(hostRunProblems(finished({ status: 1 }), expected)).toStrictEqual([
      'output does not match /not there/: (empty)',
    ]);
  });

  it('[LR-21] partial output from a failed spawn cannot prove a completed run', () => {
    const expected: HostExpectation = { status: 1, diagnostic: /no-restricted-syntax/ };
    const partial = attempt({ status: 1, stdout: FINDING });
    const overflow = runWith({ ...partial, errorCode: 'ENOBUFS' });
    const completed = runWith(partial);
    for (const { result, calls, lines } of [overflow, completed]) {
      expect(result).toMatchObject({ status: 1, stdout: FINDING });
      expect([calls, lines]).toStrictEqual([1, []]);
    }
    expect(overflow.result.crash).toBe('spawn ENOBUFS');
    expect(hostRunProblems(overflow.result, expected)).toStrictEqual(['crashed: spawn ENOBUFS']);
    expect(completed.result.crash).toBeUndefined();
    expect(hostRunProblems(completed.result, expected)).toStrictEqual([]);
  });

  it('[LR-34] [regression] a retry with an exit status and a spawn error is a crash', () => {
    const expected: HostExpectation = { status: 1, diagnostic: /no-restricted-syntax/ };
    const overflow = attempt({ status: 1, stdout: FINDING, errorCode: 'ENOBUFS' });
    const { result, calls, lines } = runWith(killed('SIGSEGV'), overflow);
    expect(result).toStrictEqual({ ...overflow, attempts: 2, crash: 'spawn ENOBUFS' });
    expect(calls).toBe(2);
    expect(lines).toStrictEqual([
      retried('signal SIGSEGV', '(empty)'),
      givenUp('spawn ENOBUFS', '(empty)'),
    ]);
    expect(hostRunProblems(result, expected)).toStrictEqual(['crashed: spawn ENOBUFS']);
  });
});
