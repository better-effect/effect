import { causeOf } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { nodeExec } from '../src/airlocks/node.ts';
import { attempt } from '../src/airlocks/attempt.ts';
import { CHILD_CHECK_OUTPUT_LIMIT, ChildCheckError, childCheck } from '../src/check/child-check.ts';
import type { CheckOptions } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding, ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PROJECT_DIR = '/work/project';

const PROJECT: ProjectInfo = {
  cwd: PROJECT_DIR,
  tsconfig: `${PROJECT_DIR}/tsconfig.json`,
  packageJson: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const LAX: CheckOptions = { strict: false, json: false };

const STRICT: CheckOptions = { strict: true, json: false };

const FINDINGS: readonly CheckFinding[] = [
  { rule: 'CK-01', file: 'src/a.ts', line: 3, message: 'first' },
  { rule: 'CK-02', file: 'src/b.ts', message: 'second' },
];

const NOT_REPORT_DETAIL = 'the output is not a JSON object with presets and findings';

const TWO_MIB = 2 * 1024 * 1024;

const PRINT_TWO_MIB = `process.stdout.write('x'.repeat(${String(TWO_MIB)}))`;

const CHILD_TEST_TIMEOUT_MS = 60_000;

interface Spawn {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly options: { readonly maxBuffer?: number } | undefined;
}

interface ScriptedPorts {
  readonly ports: Ports;
  readonly spawns: Spawn[];
}

const answer = (code: number, stdout: string, stderr = ''): ExecResult => ({
  code,
  stdout,
  stderr,
});

function scriptedPorts(reply: () => Promise<ExecResult>): ScriptedPorts {
  const spawns: Spawn[] = [];
  const ports: Ports = {
    ...fakeWorld().ports,
    exec: {
      run: async (command, args, cwd, options) => {
        spawns.push({ command, args, cwd, options });
        return reply();
      },
    },
  };
  return { ports, spawns };
}

const replying = (result: ExecResult): ScriptedPorts =>
  scriptedPorts(async () => Promise.resolve(result));

async function failureOf(scripted: ScriptedPorts, options: CheckOptions = LAX): Promise<unknown> {
  const outcome = await attempt(async () =>
    promiseOfOp(childCheck(PROJECT, options, scripted.ports)),
  );
  return outcome.kind === 'ok' ? undefined : causeOf(outcome);
}

describe('childCheck starts one child process per check', () => {
  it('[CC-01] runs the CLI entry with check and json output in the project folder', async () => {
    const scripted = replying(answer(0, '[]'));
    await promiseOfOp(childCheck(PROJECT, LAX, scripted.ports));
    expect(scripted.spawns).toHaveLength(1);
    const [spawn] = scripted.spawns;
    expect(spawn?.command).toBe(process.execPath);
    expect(spawn?.args).toStrictEqual([process.argv[1], 'check', '--format=json']);
    expect(spawn?.cwd).toBe(PROJECT_DIR);
  });

  it('[CC-01] asks the exec port for the large output limit', async () => {
    const scripted = replying(answer(0, '[]'));
    await promiseOfOp(childCheck(PROJECT, LAX, scripted.ports));
    expect(scripted.spawns[0]?.options).toStrictEqual({ maxBuffer: CHILD_CHECK_OUTPUT_LIMIT });
    expect(CHILD_CHECK_OUTPUT_LIMIT).toBeGreaterThan(1024 * 1024);
  });

  it('[CC-01] never adds --strict, also when the options are strict', async () => {
    const lax = replying(answer(0, '[]'));
    const strict = replying(answer(0, '[]'));
    await promiseOfOp(childCheck(PROJECT, LAX, lax.ports));
    await promiseOfOp(childCheck(PROJECT, STRICT, strict.ports));
    expect(lax.spawns[0]?.args).not.toContain('--strict');
    expect(strict.spawns[0]?.args).not.toContain('--strict');
    expect(strict.spawns[0]?.args.slice(-2)).toStrictEqual(['check', '--format=json']);
    expect(strict.spawns[0]?.args).toStrictEqual(lax.spawns[0]?.args);
  });
});

describe('childCheck reads the findings a child prints', () => {
  it('[CC-02] returns the printed findings when the child exits 1', async () => {
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, JSON.stringify(FINDINGS))).ports),
    );
    expect(result.findings).toStrictEqual(FINDINGS);
    expect([result.clean, result.exitCode, result.warnings]).toStrictEqual([false, 1, []]);
  });

  it('[CC-02] is clean only when the printed array is empty', async () => {
    const result = await promiseOfOp(childCheck(PROJECT, LAX, replying(answer(0, '[]\n')).ports));
    expect(result.findings).toStrictEqual([]);
    expect([result.clean, result.exitCode]).toStrictEqual([true, 0]);
  });

  it('[CC-02] keeps the order of the findings and a finding without a line', async () => {
    const reversed = [...FINDINGS].toReversed();
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, JSON.stringify(reversed))).ports),
    );
    expect(result.findings).toStrictEqual(reversed);
  });
});

describe('childCheck fails loudly', () => {
  const badExits: readonly [string, ExecResult][] = [
    ['exits 2', answer(2, '', 'usage: unknown flag')],
    ['exits 7', answer(7, '', 'better-effect check: internal error: boom')],
    ['exits 1 with no output', answer(1, '', 'killed')],
  ];

  it('[CC-03] throws ChildCheckError that names the exit code and the stderr text', async () => {
    const error = await failureOf(replying(answer(2, '', 'usage: unknown flag\n')));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(error instanceof Error ? error.message : '').toContain('2');
    expect(error instanceof Error ? error.message : '').toContain('usage: unknown flag');
    expect(error instanceof ChildCheckError ? error.code : undefined).toBe(2);
    expect(error instanceof ChildCheckError ? error.detail : undefined).toBe('usage: unknown flag');
  });

  for (const [title, result] of badExits) {
    it(`[CC-03] never returns an empty result when the child ${title}`, async () => {
      const error = await failureOf(replying(result));
      expect(error).toBeInstanceOf(ChildCheckError);
    });
  }

  const badOutputs: readonly [string, string][] = [
    ['text that is not JSON', 'check finished'],
    ['no output', ''],
    ['a JSON object', '{"findings":[]}'],
    ['a JSON string', '"[]"'],
    ['an array of numbers', '[1,2]'],
    ['an entry without a message', '[{"rule":"CK-01","file":"src/a.ts"}]'],
    ['an entry with a text line', '[{"rule":"CK-01","file":"src/a.ts","line":"3","message":"m"}]'],
    ['cut off JSON', '[{"rule":"CK-01","file":"src/a'],
  ];

  for (const [title, stdout] of badOutputs) {
    it(`[CC-03] throws when the child exits 0 and prints ${title}`, async () => {
      const error = await failureOf(replying(answer(0, stdout)));
      expect(error).toBeInstanceOf(ChildCheckError);
    });
  }

  it('[CC-03] throws when the child exits 1 and prints text that is not findings', async () => {
    const error = await failureOf(replying(answer(1, 'not json', 'stack trace')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CC-03] passes on the error when the process does not start', async () => {
    const scripted = scriptedPorts(async () => Promise.reject(new Error('spawn failed')));
    const outcome = await attempt(async () =>
      promiseOfOp(childCheck(PROJECT, LAX, scripted.ports)),
    );
    expect(outcome.kind === 'ok').toBe(false);
    expect(outcome.kind === 'ok' ? '' : String(causeOf(outcome))).toContain('spawn failed');
  });
});

describe(
  'the node exec port limits the output of a child',
  { timeout: CHILD_TEST_TIMEOUT_MS },
  () => {
    it('[CC-04] returns 2 MiB of text when the caller raises maxBuffer', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd(), {
        maxBuffer: CHILD_CHECK_OUTPUT_LIMIT,
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toHaveLength(TWO_MIB);
    });

    it('[CC-04] [regression] fails with the default 1 MiB limit', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd());
      expect(result.code).not.toBe(0);
      expect(result.stdout.length).toBeLessThan(TWO_MIB);
    });

    it('[CC-04] [regression] a call with three arguments runs as before', async () => {
      const result = await nodeExec.run(
        process.execPath,
        ['-e', "process.stdout.write('ok')"],
        process.cwd(),
      );
      expect(result).toStrictEqual({ code: 0, stdout: 'ok', stderr: '' });
    });

    it('[CC-04] [regression] a small maxBuffer still stops a larger output', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd(), {
        maxBuffer: 1024,
      });
      expect(result.code).not.toBe(0);
      expect(result.stdout.length).toBeLessThan(TWO_MIB);
    });
  },
);

describe('childCheck reads the presets a child prints', () => {
  const printed = (presets: unknown, findings: unknown = FINDINGS): string =>
    JSON.stringify({ presets, findings });

  const detailOf = (error: unknown): string | undefined =>
    error instanceof ChildCheckError ? error.detail : undefined;

  it('[CC-05] returns the presets and the findings of the object the child prints', async () => {
    const presets = ['migrate-from-effect', 'strict'];
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printed(presets))).ports),
    );
    expect(result.presets).toStrictEqual(presets);
    expect(result.findings).toStrictEqual(FINDINGS);
    expect([result.clean, result.exitCode]).toStrictEqual([false, 1]);
  });

  it('[CC-05] keeps the preset order the child prints', async () => {
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printed(['strict']))).ports),
    );
    expect(result.presets).toStrictEqual(['strict']);
  });

  it('[CC-05] is clean only when the printed findings are empty', async () => {
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(0, printed(['strict'], []))).ports),
    );
    expect(result.findings).toStrictEqual([]);
    expect([result.clean, result.exitCode]).toStrictEqual([true, 0]);
  });

  it('[CC-05] [regression] a bare array of findings still reads, with no presets', async () => {
    const result = await promiseOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, JSON.stringify(FINDINGS))).ports),
    );
    expect(result.presets).toBeUndefined();
    expect(result.findings).toStrictEqual(FINDINGS);
  });

  it('[CC-05] throws when the object has no presets', async () => {
    const bare: readonly unknown[] = [[], FINDINGS];
    for (const findings of bare) {
      const error = await failureOf(replying(answer(0, JSON.stringify({ findings }))));
      expect(error).toBeInstanceOf(ChildCheckError);
      expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
    }
  });

  it('[CC-05] throws when a preset name is not migrate-from-effect or strict', async () => {
    const error = await failureOf(replying(answer(0, printed(['recommended'], []))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });

  it('[CC-05] throws when the presets are not a list', async () => {
    const error = await failureOf(replying(answer(0, printed('strict', []))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });

  it('[CC-05] throws when the findings of the object are not findings', async () => {
    const entry = { rule: 'CK-01', file: 'src/a.ts' };
    const error = await failureOf(replying(answer(1, printed(['strict'], [entry]))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });
});
