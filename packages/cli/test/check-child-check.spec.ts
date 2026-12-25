import { causeOf, panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeExec } from '../src/node-host.ts';
import { attempt } from '../src/airlocks/attempt.ts';
import { CHILD_CHECK_OUTPUT_LIMIT, ChildCheckError, childCheck } from '../src/check/child-check.ts';
import type { CheckOptions } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding, CheckPreset, ProjectInfo } from '../src/types.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  realPorts,
} from './support/project.ts';

const PROJECT_DIR = '/work/project';

const PROJECT: ProjectInfo = {
  cwd: PROJECT_DIR,
  tsconfig: `${PROJECT_DIR}/tsconfig.json`,
  packageJson: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
  airlocks: ROOT_AIRLOCKS,
};

const LAX: CheckOptions = { strict: false, json: false };

const STRICT: CheckOptions = { strict: true, json: false };

const FINDINGS: readonly CheckFinding[] = [
  { rule: 'CK-01', file: 'src/a.ts', line: 3, message: 'first' },
  { rule: 'CK-02', file: 'src/b.ts', message: 'second' },
];

const BOTH_PRESETS: readonly CheckPreset[] = ['migrate-from-effect', 'strict'];

const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

const PLAIN_SOURCE = 'export const plain = 1;\n';

const RACE_FINDING: CheckFinding = {
  rule: '@better-effect/race-semantics',
  file: 'src/plain.ts',
  line: 4,
  message: 'race',
};

const IMPORT_FINDING: CheckFinding = {
  rule: '@better-effect/no-effect-import',
  file: 'src/late.ts',
  line: 1,
  message: 'effect import',
};

const SPAN_FINDING: CheckFinding = {
  rule: '@better-effect/no-dynamic-span-name',
  file: 'src/plain.ts',
  line: 1,
  message: 'dynamic span name',
};

const CUSTOM_FINDING: CheckFinding = {
  rule: 'CK-01',
  file: 'src/plain.ts',
  line: 1,
  message: 'custom finding',
};

const SCOPE_FINDINGS: readonly CheckFinding[] = [
  RACE_FINDING,
  IMPORT_FINDING,
  SPAN_FINDING,
  CUSTOM_FINDING,
];

const PLAIN_SCOPE: readonly string[] = ['src/plain.ts'];

const EFFECT_SCOPE: readonly string[] = ['src/late.ts'];

afterAll(cleanupProjects);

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

function scriptedPorts(
  reply: () => Promise<ExecResult>,
  base: Ports = fakeWorld().ports,
): ScriptedPorts {
  const spawns: Spawn[] = [];
  const ports: Ports = {
    ...base,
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

const printed = (presets: unknown, findings: unknown = FINDINGS): string =>
  JSON.stringify({ presets, findings });

const printedStrict = (findings: readonly CheckFinding[] = []): string =>
  printed(['strict'], findings);

const refusingPorts = (): Ports => {
  const refuse = async (): Promise<never> => Promise.reject(new Error('read'));
  const base = fakeWorld().ports;
  return {
    ...base,
    fs: {
      readText: refuse,
      writeText: refuse,
      exists: refuse,
      list: refuse,
      rename: refuse,
      remove: refuse,
    },
    git: { isClean: refuse, headSha: refuse },
  };
};

async function failureOf(scripted: ScriptedPorts, options: CheckOptions = LAX): Promise<unknown> {
  const outcome = await attempt(async () =>
    valueOfOp(childCheck(PROJECT, options, scripted.ports)),
  );
  return outcome.kind === 'ok' ? undefined : causeOf(outcome);
}

describe('childCheck starts one child process per check', () => {
  it('[CHK-01] [regression] runs the CLI entry with check and json output in the project folder', async () => {
    const scripted = replying(answer(0, printedStrict()));
    await valueOfOp(childCheck(PROJECT, LAX, scripted.ports));
    expect(scripted.spawns).toHaveLength(1);
    const [spawn] = scripted.spawns;
    expect(spawn?.command).toBe(process.execPath);
    expect(spawn?.args).toStrictEqual([process.argv[1], 'check', '--format=json']);
    expect(spawn?.cwd).toBe(PROJECT_DIR);
  });

  it('[CHK-02] [regression] asks the exec port for the large output limit', async () => {
    const scripted = replying(answer(0, printedStrict()));
    await valueOfOp(childCheck(PROJECT, LAX, scripted.ports));
    expect(scripted.spawns[0]?.options).toStrictEqual({ maxBuffer: CHILD_CHECK_OUTPUT_LIMIT });
    expect(CHILD_CHECK_OUTPUT_LIMIT).toBeGreaterThan(1024 * 1024);
  });

  it('[CHK-03] [regression] never adds --strict, also when the options are strict', async () => {
    const lax = replying(answer(0, printedStrict()));
    const strict = replying(answer(0, printedStrict()));
    await valueOfOp(childCheck(PROJECT, LAX, lax.ports));
    await valueOfOp(childCheck(PROJECT, STRICT, strict.ports));
    expect(lax.spawns[0]?.args).not.toContain('--strict');
    expect(strict.spawns[0]?.args).not.toContain('--strict');
    expect(strict.spawns[0]?.args.slice(-2)).toStrictEqual(['check', '--format=json']);
    expect(strict.spawns[0]?.args).toStrictEqual(lax.spawns[0]?.args);
  });
});

describe('childCheck reads the findings a child prints', () => {
  it('[CHK-04] [regression] returns the printed findings when the child exits 1', async () => {
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printedStrict(FINDINGS))).ports),
    );
    expect(result.findings).toStrictEqual(FINDINGS);
    expect([result.clean, result.exitCode, result.warnings]).toStrictEqual([false, 1, []]);
  });

  it('[CHK-05] [regression] is clean only when the printed findings are empty', async () => {
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(0, `${printedStrict()}\n`)).ports),
    );
    expect(result.findings).toStrictEqual([]);
    expect([result.clean, result.exitCode]).toStrictEqual([true, 0]);
  });

  it('[CHK-06] [regression] keeps the order of the findings and a finding without a line', async () => {
    const reversed = [...FINDINGS].toReversed();
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printedStrict(reversed))).ports),
    );
    expect(result.findings).toStrictEqual(reversed);
  });
});

describe('childCheck fails loudly', () => {
  it('[CHK-07] [regression] throws ChildCheckError that names the exit code and the stderr text', async () => {
    const error = await failureOf(replying(answer(2, '', 'usage: unknown flag\n')));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(error instanceof Error ? error.message : '').toContain('2');
    expect(error instanceof Error ? error.message : '').toContain('usage: unknown flag');
    expect(error instanceof ChildCheckError ? error.code : undefined).toBe(2);
    expect(error instanceof ChildCheckError ? error.detail : undefined).toBe('usage: unknown flag');
  });

  it('[CHK-08] [regression] never returns an empty result when the child exits 2', async () => {
    const error = await failureOf(replying(answer(2, '', 'usage: unknown flag')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-09] [regression] never returns an empty result when the child exits 7', async () => {
    const error = await failureOf(
      replying(answer(7, '', 'better-effect check: internal error: boom')),
    );
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-10] [regression] never returns an empty result when the child exits 1 with no output', async () => {
    const error = await failureOf(replying(answer(1, '', 'killed')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-11] [regression] throws when the child exits 0 and prints text that is not JSON', async () => {
    const error = await failureOf(replying(answer(0, 'check finished')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-12] [regression] throws when the child exits 0 and prints no output', async () => {
    const error = await failureOf(replying(answer(0, '')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-13] [regression] throws when the child exits 0 and prints a JSON object', async () => {
    const error = await failureOf(replying(answer(0, '{"findings":[]}')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-14] [regression] throws when the child exits 0 and prints a JSON string', async () => {
    const error = await failureOf(replying(answer(0, '"[]"')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-15] [regression] throws when the child exits 0 and prints an array of numbers', async () => {
    const error = await failureOf(replying(answer(0, '[1,2]')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-16] [regression] throws when the child exits 0 and prints an entry without a message', async () => {
    const error = await failureOf(replying(answer(0, '[{"rule":"CK-01","file":"src/a.ts"}]')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-17] [regression] throws when the child exits 0 and prints an entry with a text line', async () => {
    const error = await failureOf(
      replying(answer(0, '[{"rule":"CK-01","file":"src/a.ts","line":"3","message":"m"}]')),
    );
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-18] [regression] throws when the child exits 0 and prints cut off JSON', async () => {
    const error = await failureOf(replying(answer(0, '[{"rule":"CK-01","file":"src/a')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-19] [regression] throws when the child exits 1 and prints text that is not findings', async () => {
    const error = await failureOf(replying(answer(1, 'not json', 'stack trace')));
    expect(error).toBeInstanceOf(ChildCheckError);
  });

  it('[CHK-20] [regression] passes on the error when the process does not start', async () => {
    const scripted = scriptedPorts(async () => Promise.reject(new Error('spawn failed')));
    const outcome = await attempt(async () => valueOfOp(childCheck(PROJECT, LAX, scripted.ports)));
    expect(outcome.kind === 'ok').toBe(false);
    expect(outcome.kind === 'ok' ? '' : String(causeOf(outcome))).toContain('spawn failed');
  });
});

describe(
  'the node exec port limits the output of a child',
  { timeout: CHILD_TEST_TIMEOUT_MS },
  () => {
    it('[CHK-21] [regression] returns 2 MiB of text when the caller raises maxBuffer', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd(), {
        maxBuffer: CHILD_CHECK_OUTPUT_LIMIT,
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toHaveLength(TWO_MIB);
    });

    it('[CHK-22] [regression] fails with the default 1 MiB limit', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd());
      expect(result.code).not.toBe(0);
      expect(result.stdout.length).toBeLessThan(TWO_MIB);
    });

    it('[CHK-23] [regression] a call with three arguments runs as before', async () => {
      const result = await nodeExec.run(
        process.execPath,
        ['-e', "process.stdout.write('ok')"],
        process.cwd(),
      );
      expect(result).toStrictEqual({ code: 0, stdout: 'ok', stderr: '' });
    });

    it('[CHK-24] [regression] a small maxBuffer still stops a larger output', async () => {
      const result = await nodeExec.run(process.execPath, ['-e', PRINT_TWO_MIB], process.cwd(), {
        maxBuffer: 1024,
      });
      expect(result.code).not.toBe(0);
      expect(result.stdout.length).toBeLessThan(TWO_MIB);
    });
  },
);

describe('childCheck reads the presets a child prints', () => {
  const detailOf = (error: unknown): string | undefined =>
    error instanceof ChildCheckError ? error.detail : undefined;

  it('[CHK-25] [regression] returns the presets and the findings of the object the child prints', async () => {
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printed(BOTH_PRESETS))).ports),
    );
    expect(result.presets).toStrictEqual(BOTH_PRESETS);
    expect(result.findings).toStrictEqual(FINDINGS);
    expect([result.clean, result.exitCode]).toStrictEqual([false, 1]);
  });

  it('[CHK-26] [regression] keeps the preset order the child prints', async () => {
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(1, printedStrict(FINDINGS))).ports),
    );
    expect(result.presets).toStrictEqual(['strict']);
  });

  it('[CHK-27] [regression] is clean only when the printed findings are empty', async () => {
    const result = await valueOfOp(
      childCheck(PROJECT, LAX, replying(answer(0, printed(['strict'], []))).ports),
    );
    expect(result.findings).toStrictEqual([]);
    expect([result.clean, result.exitCode]).toStrictEqual([true, 0]);
  });

  it('[CHK-28] throws when the child prints a bare array of findings', async () => {
    const error = await failureOf(replying(answer(1, JSON.stringify(FINDINGS))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });

  it('[CHK-29] [regression] throws when the object has no presets', async () => {
    const bare: readonly unknown[] = [[], FINDINGS];
    for (const findings of bare) {
      const error = await failureOf(replying(answer(0, JSON.stringify({ findings }))));
      expect(error).toBeInstanceOf(ChildCheckError);
      expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
    }
  });

  it('[CHK-30] [regression] throws when a preset name is not migrate-from-effect or strict', async () => {
    const error = await failureOf(replying(answer(0, printed(['recommended'], []))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });

  it('[CHK-31] [regression] throws when the presets are not a list', async () => {
    const error = await failureOf(replying(answer(0, printed('strict', []))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });

  it('[CHK-32] [regression] throws when the findings of the object are not findings', async () => {
    const entry = { rule: 'CK-01', file: 'src/a.ts' };
    const error = await failureOf(replying(answer(1, printed(['strict'], [entry]))));
    expect(error).toBeInstanceOf(ChildCheckError);
    expect(detailOf(error)).toBe(NOT_REPORT_DETAIL);
  });
});

describe(
  'childCheck keeps the rules of the scope presets',
  { timeout: PIPELINE_TEST_TIMEOUT_MS },
  () => {
    const SENTINEL = new Error('files unreadable');

    async function scopedProject(findings: readonly CheckFinding[]) {
      const dir = await makeProject({ 'src/late.ts': LATE_SOURCE, 'src/plain.ts': PLAIN_SOURCE });
      const scripted = scriptedPorts(
        async () =>
          Promise.resolve(answer(findings.length === 0 ? 0 : 1, printed(BOTH_PRESETS, findings))),
        realPorts,
      );
      return { project: await projectInfo(dir), scripted };
    }

    async function runScoped(findings: readonly CheckFinding[], files: readonly string[]) {
      const { project, scripted } = await scopedProject(findings);
      return valueOfOp(childCheck(project, { ...LAX, files }, scripted.ports));
    }

    it('[CHK-33] a plain-file scope drops the findings of migrate-only rules', async () => {
      const result = await runScoped(SCOPE_FINDINGS, PLAIN_SCOPE);
      expect(result.presets).toStrictEqual(['strict']);
      expect(result.findings).toStrictEqual([SPAN_FINDING, CUSTOM_FINDING]);
    });

    it('[CHK-34] keeps findings that come from no lint rule', async () => {
      const result = await runScoped([CUSTOM_FINDING], PLAIN_SCOPE);
      expect(result.presets).toStrictEqual(['strict']);
      expect(result.findings).toStrictEqual([CUSTOM_FINDING]);
      expect([result.clean, result.exitCode]).toStrictEqual([false, 1]);
    });

    it('[CHK-35] is clean when only migrate-only findings were printed', async () => {
      const result = await runScoped([RACE_FINDING], PLAIN_SCOPE);
      expect(result.presets).toStrictEqual(['strict']);
      expect(result.findings).toStrictEqual([]);
      expect([result.clean, result.exitCode]).toStrictEqual([true, 0]);
    });

    it('[CHK-36] [regression] an Effect-file scope keeps both presets and every finding', async () => {
      const result = await runScoped(SCOPE_FINDINGS, EFFECT_SCOPE);
      expect(result.presets).toStrictEqual(BOTH_PRESETS);
      expect(result.findings).toStrictEqual(SCOPE_FINDINGS);
    });

    it('[CHK-37] [regression] no file arguments return the printed report and read no project file', async () => {
      const scripted = scriptedPorts(
        async () => Promise.resolve(answer(1, printed(BOTH_PRESETS, SCOPE_FINDINGS))),
        refusingPorts(),
      );
      const result = await valueOfOp(childCheck(PROJECT, LAX, scripted.ports));
      expect(result.presets).toStrictEqual(BOTH_PRESETS);
      expect(result.findings).toStrictEqual(SCOPE_FINDINGS);
    });

    it('[CHK-38] rejects when the files getter throws', async () => {
      const scripted = replying(answer(0, printedStrict()));
      const options: CheckOptions = {
        ...LAX,
        get files(): readonly string[] {
          return panic(SENTINEL);
        },
      };
      expect(await failureOf(scripted, options)).toBe(SENTINEL);
      expect(scripted.spawns).toStrictEqual([]);
    });

    it('[CHK-39] rejects when the options proxy trap throws', async () => {
      const scripted = replying(answer(0, printedStrict()));
      const options = new Proxy(LAX, {
        get(target, key, receiver): unknown {
          if (key === 'files') return panic(SENTINEL);
          return Reflect.get(target, key, receiver);
        },
      });
      expect(await failureOf(scripted, options)).toBe(SENTINEL);
      expect(scripted.spawns).toStrictEqual([]);
    });

    it('[CHK-40] reads files once when its getter changes values', async () => {
      const { project, scripted } = await scopedProject(SCOPE_FINDINGS);
      let reads = 0;
      const options: CheckOptions = {
        ...LAX,
        get files(): readonly string[] {
          reads += 1;
          return reads === 1 ? PLAIN_SCOPE : EFFECT_SCOPE;
        },
      };
      const result = await valueOfOp(childCheck(project, options, scripted.ports));
      expect(reads).toBe(1);
      expect(result.presets).toStrictEqual(['strict']);
      expect(result.findings).toStrictEqual([SPAN_FINDING, CUSTOM_FINDING]);
    });
  },
);
