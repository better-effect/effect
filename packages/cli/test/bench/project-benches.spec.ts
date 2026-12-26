import { basename, join } from 'node:path';
import { NamedError, panic, run, yieldNow } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { measureProjectBenches } from '../../src/bench/project-benches.ts';
import type { ProjectBenches } from '../../src/bench/project-benches.ts';
import { series } from '../../src/bench/stats.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import { projectBenchLines, projectBenchSummary } from '../../src/report-project-benches.ts';
import { fakeWorld } from '../support/fake-ports.ts';
import type { ExecCall, FakeWorld } from '../support/fake-ports.ts';
import { valueOfOp } from '../support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  realPorts,
} from '../support/project.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };
const PARSE = 'src/parse.bench.ts';
const PARSE_ID = 'src/parse.bench.ts > parse';
const BEFORE_TIMES = [2, 1.98, 2.06, 1.99, 2.07];
const AFTER_TIMES = [1, 0.99, 1.01, 0.995, 1.005];

interface Child {
  readonly file: string;
  readonly side: 'before' | 'after';
  readonly round: number;
}

interface Row {
  readonly name: string;
  readonly latency?: number;
}

class ChildError extends NamedError('ChildError')<{ readonly message: string }> {}

function printed(rows: readonly Row[]): ExecResult {
  return { code: 0, stdout: `\nbetter-effect-bench:${JSON.stringify(rows)}\n`, stderr: '' };
}

function failed(stderr: string, code = 1): ExecResult {
  return { code, stdout: '', stderr };
}

function timed(times: readonly number[], round: number, name = 'parse'): ExecResult {
  return printed([{ name, latency: times[round % times.length] ?? 0 }]);
}

const quiet = (child: Child): ExecResult =>
  timed(child.side === 'before' ? BEFORE_TIMES : AFTER_TIMES, child.round);

function benchWorld(
  answer: (child: Child) => ExecResult,
  beforeFiles: readonly string[] = [PARSE],
  afterFiles: readonly string[] = beforeFiles,
): FakeWorld {
  const rounds = new Map<string, number>();
  const entries = [
    ...beforeFiles.map((file) => [join(BEFORE.path, file), ''] as const),
    ...afterFiles.map((file) => [join(AFTER.path, file), ''] as const),
  ];
  return fakeWorld({
    files: Object.fromEntries(entries),
    exec: (call) => {
      const side = call.args.at(-1) === AFTER.path ? 'after' : 'before';
      const file = basename(call.args.at(-2) ?? '');
      const key = `${side} ${file}`;
      const round = rounds.get(key) ?? 0;
      rounds.set(key, round + 1);
      return answer({ file, side, round });
    },
  });
}

async function measure(ports: Ports): Promise<ProjectBenches | undefined> {
  return valueOfOp(measureProjectBenches(BEFORE, AFTER, ports));
}

function started(call: ExecCall): { readonly args: readonly string[]; readonly cwd: string } {
  return { args: call.args.slice(-2), cwd: call.cwd };
}

function childOf(side: Worktree, file: string) {
  return { args: [join(side.path, file), side.path], cwd: join(side.path, 'src') };
}

function inTurns(file: string, rounds = 5) {
  return Array.from({ length: rounds }, () => [childOf(BEFORE, file), childOf(AFTER, file)]).flat();
}

function task(id: string, values: readonly number[]) {
  return { id, series: series(values, 'ms') };
}

function compared(id: string, before: readonly number[], after: readonly number[], ratio: number) {
  return { id, before: task(id, before), after: task(id, after), ratio };
}

function reportOf(benches: ProjectBenches | undefined): readonly string[] {
  return projectBenchLines({ benches }).filter((line) => line !== '');
}

function rejecting(ports: Ports, thrown: Error): Ports {
  const exec: Ports['exec'] = {
    run: async (command, args, cwd) =>
      args.at(-1) === AFTER.path ? Promise.reject(thrown) : ports.exec.run(command, args, cwd),
  };
  return { ...ports, exec };
}

function answeringNothing(ports: Ports): Ports {
  const exec: Ports['exec'] = { run: ports.exec.run };
  Object.defineProperty(exec, 'run', {
    value: async (command: string, args: readonly string[], cwd: string) =>
      args.at(-1) === AFTER.path ? null : ports.exec.run(command, args, cwd),
  });
  return { ...ports, exec };
}

function closed(ports: Ports, folders: readonly string[]): Ports {
  const list = async (dir: string): Promise<readonly string[]> =>
    folders.includes(dir)
      ? Promise.reject(new ChildError({ message: 'EACCES' }))
      : ports.fs.list(dir);
  return { ...ports, fs: { ...ports.fs, list } };
}

function afterFailures(benches: ProjectBenches | undefined) {
  return benches?.failures.map(({ path, side, reason }) => [path, side, reason.length > 0]);
}

const ONE_AFTER_FAILURE = [[PARSE, 'after', true]];

async function reasonAfter(answer: ExecResult): Promise<string | undefined> {
  const world = benchWorld((child) => (child.side === 'after' ? answer : quiet(child)));
  const benches = await measure(world.ports);
  return benches?.failures[0]?.reason;
}

const STAND_IN = `export class Bench {
  tasks = [];
  add(name, fn) {
    this.tasks.push({ name, fn });
    return this;
  }
  async run() {
    for (const task of this.tasks) task.result = { latency: { mean: await task.fn() } };
  }
  runSync() {
    for (const task of this.tasks) task.result = { latency: { mean: task.fn() } };
  }
}
`;

const ESM_BENCH = (name: string, method: string): string =>
  `import { readFileSync } from 'node:fs';
import { Bench } from 'tinybench';

const file: string = 'latency.txt';
const bench = new Bench();
bench.add('${name}', () => Number(readFileSync(file, 'utf8')));
await bench.${method}();
`;

const CTS_BENCH = `const { readFileSync } = require('node:fs');

const file: string = 'latency.txt';
import('tinybench').then(async ({ Bench }) => {
  const bench = new Bench();
  bench.add('c', () => Number(readFileSync(file, 'utf8')));
  await bench.run();
});
`;

async function standInProject(latency: string): Promise<Worktree> {
  const path = await makeProject({
    'package.json': JSON.stringify({ name: 'sample', type: 'module' }),
    'node_modules/tinybench/package.json': JSON.stringify({
      name: 'tinybench',
      type: 'module',
      exports: './index.js',
    }),
    'node_modules/tinybench/index.js': STAND_IN,
    'latency.txt': latency,
    'src/a.bench.ts': ESM_BENCH('a', 'run'),
    'src/b.bench.mts': ESM_BENCH('b', 'runSync'),
    'src/c.bench.cts': CTS_BENCH,
  });
  return { path, gitSha: 'abc1234' };
}

describe('the project benches', () => {
  afterEach(cleanupProjects);

  it('[HB-01] each side runs five times in turns for each file and the medians are compared', async () => {
    const files = ['src/a.bench.ts', 'src/b.bench.mts', 'src/c.bench.cts'];
    const world = benchWorld(quiet, files);

    const benches = await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual(files.flatMap((file) => inTurns(file)));
    expect(benches).toStrictEqual({
      comparisons: files.map((file) => compared(`${file} > parse`, BEFORE_TIMES, AFTER_TIMES, 0.5)),
      failures: [],
    });
    expect(reportOf(benches).slice(0, 3)).toStrictEqual([
      '## Project benches',
      'Each time is the median of 5 rounds. The exit code does not change.',
      '- src/a.bench.ts > parse: before 2.000 ms (cv 1.9%), after 1.000 ms (cv 0.7%), ratio 0.50',
    ]);
    expect(projectBenchSummary({ benches })).toBe('benches: 3 compared, 0 not measured');
  });

  it('[HB-02] a project with no bench file starts no process and gives no result, section or summary', async () => {
    const world = benchWorld(quiet, ['src/index.ts']);

    const benches = await measure(world.ports);

    expect(benches).toBeUndefined();
    expect(world.execCalls).toStrictEqual([]);
    expect(projectBenchLines({})).toStrictEqual([]);
    expect(projectBenchLines(undefined)).toStrictEqual([]);
    expect(projectBenchSummary({})).toBeUndefined();
    expect(projectBenchSummary(undefined)).toBeUndefined();
  });

  it('[HB-03] a side that fails is recorded once and the other side is measured', async () => {
    const stderr = 'file:///x.ts:1\n  throw new TypeError("boom");\n\nTypeError: boom\n    at x\n';
    const world = benchWorld((child) => (child.side === 'after' ? failed(stderr) : quiet(child)));

    const benches = await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual([
      childOf(BEFORE, PARSE),
      childOf(AFTER, PARSE),
      ...Array.from({ length: 4 }, () => childOf(BEFORE, PARSE)),
    ]);
    expect(benches).toStrictEqual({
      comparisons: [{ id: PARSE_ID, before: task(PARSE_ID, BEFORE_TIMES) }],
      failures: [{ path: PARSE, side: 'after', reason: 'exit 1: TypeError: boom' }],
    });
    expect(reportOf(benches)).toContain(
      '- src/parse.bench.ts after: not measured: exit 1: TypeError: boom',
    );
    expect(projectBenchSummary({ benches })).toBe('benches: 0 compared, 1 not measured');
    expect(reportOf(benches).filter((line) => line.startsWith(`- ${PARSE_ID}: `))).toStrictEqual([
      expect.stringContaining('before 2.000 ms (cv 1.9%)'),
    ]);
  });

  it('[HB-04] a file that stays noisy runs again two times and is then marked noisy', async () => {
    const attempts = [
      [1, 2, 1, 2, 1],
      [2, 4, 2, 4, 2],
      [3, 6, 3, 6, 3],
    ];
    const world = benchWorld((child) =>
      timed(attempts[Math.floor(child.round / 5)] ?? [], child.round % 5),
    );

    const benches = await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual(inTurns(PARSE, 15));
    expect(benches).toStrictEqual({
      comparisons: [compared(PARSE_ID, [3, 6, 3, 6, 3], [3, 6, 3, 6, 3], 1)],
      failures: [],
    });
    expect(benches?.comparisons[0]?.after?.series.noisy).toBe(true);
    expect(reportOf(benches).filter((line) => line.startsWith(`- ${PARSE_ID}: `))).toStrictEqual([
      expect.stringContaining('noisy'),
    ]);
  });

  it('[HB-312-1] a rerun of a noisy file that fails on a side keeps the earlier result of that side as noisy', async () => {
    const noisy = [1, 2, 1, 2, 1];
    const world = benchWorld((child) => {
      if (child.side === 'before') return quiet(child);
      return child.round < 5 ? timed(noisy, child.round) : failed('Error: gone\n');
    });

    const benches = await measure(world.ports);

    expect(benches?.comparisons).toStrictEqual([compared(PARSE_ID, BEFORE_TIMES, noisy, 0.5)]);
    expect(benches?.comparisons[0]?.after?.series.noisy).toBe(true);
  });

  it('[HB-312-2] a noisy file that is quiet on the first rerun runs no third time', async () => {
    const world = benchWorld((child) =>
      child.round < 5 ? timed([1, 2, 1, 2, 1], child.round) : quiet(child),
    );

    const benches = await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual(inTurns(PARSE, 10));
    expect(benches?.comparisons).toStrictEqual([
      compared(PARSE_ID, BEFORE_TIMES, AFTER_TIMES, 0.5),
    ]);
  });

  it(
    '[HB-05] a real child measures a TypeScript bench of each form from the project root',
    async () => {
      const before = await standInProject('2');
      const after = await standInProject('1');

      const benches = await valueOfOp(measureProjectBenches(before, after, realPorts));

      expect(benches).toStrictEqual({
        comparisons: ['src/a.bench.ts > a', 'src/b.bench.mts > b', 'src/c.bench.cts > c'].map(
          (id) => compared(id, [2, 2, 2, 2, 2], [1, 1, 1, 1, 1], 0.5),
        ),
        failures: [],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[HB-09] an exec that rejects is a failure with its message and not a failed step', async () => {
    const world = benchWorld(quiet);

    const benches = await measure(
      rejecting(world.ports, new ChildError({ message: 'spawn ENOMEM' })),
    );

    expect(benches).toStrictEqual({
      comparisons: [{ id: PARSE_ID, before: task(PARSE_ID, BEFORE_TIMES) }],
      failures: [{ path: PARSE, side: 'after', reason: 'spawn ENOMEM' }],
    });
  });

  it('[HB-312-10] a thrown value with no text form gives a reason that says so', async () => {
    const thrown = new Proxy(new ChildError({ message: 'hidden' }), {
      get: (target, key): unknown =>
        key === 'message'
          ? panic(new ChildError({ message: 'no text' }))
          : Reflect.get(target, key),
    });

    const benches = await measure(rejecting(benchWorld(quiet).ports, thrown));

    expect(benches?.failures).toStrictEqual([
      { path: PARSE, side: 'after', reason: 'the error has no text form' },
    ]);
  });

  it('[HB-312-11] a child result that cannot be read is a failure of its side', async () => {
    const unreadable: ExecResult = {
      get code(): number {
        return panic(new ChildError({ message: 'unreadable' }));
      },
      stdout: '',
      stderr: '',
    };
    const world = benchWorld((child) => (child.side === 'after' ? unreadable : quiet(child)));

    expect(afterFailures(await measure(world.ports))).toStrictEqual(ONE_AFTER_FAILURE);
    expect(afterFailures(await measure(answeringNothing(benchWorld(quiet).ports)))).toStrictEqual(
      ONE_AFTER_FAILURE,
    );
  });

  it('[HB-312-12] a reason holds at most 300 characters', async () => {
    const atLimit = await reasonAfter(failed('x'.repeat(292)));
    const overLimit = await reasonAfter(failed('x'.repeat(293)));

    expect(atLimit).toBe(`exit 1: ${'x'.repeat(292)}`);
    expect(overLimit?.length).toBe(300);
  });

  it('[HB-312-13] the reason of a failed child holds its exit code and all of an error output with no error name', async () => {
    expect(await reasonAfter(failed('boom\n', 2))).toBe('exit 2: boom');
  });

  it('[HB-10] each child output with no usable result gives a failure with a reason', async () => {
    const forms: readonly (readonly [string, ExecResult])[] = [
      ['no result line', { code: 0, stdout: 'done\n', stderr: '' }],
      ['broken JSON', { code: 0, stdout: 'better-effect-bench:[{\n', stderr: '' }],
      ['no list', { code: 0, stdout: 'better-effect-bench:{}\n', stderr: '' }],
      ['empty list', printed([])],
      ['null row', { code: 0, stdout: 'better-effect-bench:[null]\n', stderr: '' }],
      ['no latency', printed([{ name: 'parse' }])],
    ];
    const seen: unknown[] = [];

    for (const [form, answer] of forms) {
      const world = benchWorld((child) => (child.side === 'after' ? answer : quiet(child)));
      seen.push([form, afterFailures(await measure(world.ports))]);
    }
    const silent = await reasonAfter(failed(''));

    expect(seen).toStrictEqual(forms.map(([form]) => [form, ONE_AFTER_FAILURE]));
    expect(
      silent?.endsWith(
        'the process gave no error output: it was stopped, or it printed more than 1 MiB',
      ),
    ).toBe(true);
  });

  it('[HB-11] no further process starts after the signal aborts during a round', async () => {
    const controller = cancellation();
    const world = benchWorld(quiet);
    const signals: (AbortSignal | undefined)[] = [];
    const exec: Ports['exec'] = {
      run: async (command, args, cwd, options) => {
        signals.push(options?.signal);
        if (signals.length === 3) controller.abort(new ChildError({ message: 'stop' }));
        return world.ports.exec.run(command, args, cwd);
      },
    };

    const outcome = await run(
      measureProjectBenches(BEFORE, AFTER, { ...world.ports, exec }),
      {},
      { signal: controller.signal },
    );
    await yieldNow();

    expect(outcome.kind).toBe('aborted');
    expect(world.execCalls).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(true);
  });

  it('[HB-12] a near miss of a bench file name or folder is no project bench', async () => {
    const world = benchWorld(quiet, [
      PARSE,
      'bench.ts',
      'src/x.bench.spec.ts',
      'src/x.benchmark.ts',
      'src/x.bench.tsx',
      'src/x.bench.js',
      'node_modules/p/y.bench.ts',
      'dist/z.bench.ts',
      'be-migration/w.bench.ts',
      'build/u.bench.ts',
      'src/v1.2/v.bench.ts',
    ]);

    await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual(inTurns(PARSE));
  });

  it('[HB-312-5] two tasks with one name and a name with a line break get distinct one-line ids', async () => {
    const world = benchWorld(() => ({
      code: 0,
      stdout: `better-effect-bench:[{"name":"old","latency":9}]\n${
        printed([
          { name: 'parse', latency: 2 },
          { name: 'parse', latency: 4 },
          { name: 'a\n  b', latency: 8 },
        ]).stdout
      }`,
      stderr: '',
    }));

    const benches = await measure(world.ports);

    expect(benches?.comparisons.map((item) => [item.id, item.after?.series.median])).toStrictEqual([
      [PARSE_ID, 2],
      ['src/parse.bench.ts > parse (2)', 4],
      ['src/parse.bench.ts > a b', 8],
    ]);
  });

  it('[HB-312-6] a file that only one side has runs on that side', async () => {
    const world = benchWorld(quiet, ['src/old.bench.ts'], ['src/new.bench.ts']);

    const benches = await measure(world.ports);

    expect(world.execCalls.map(started)).toStrictEqual([
      ...Array.from({ length: 5 }, () => childOf(AFTER, 'src/new.bench.ts')),
      ...Array.from({ length: 5 }, () => childOf(BEFORE, 'src/old.bench.ts')),
    ]);
    expect(benches).toStrictEqual({
      comparisons: [
        { id: 'src/new.bench.ts > parse', after: task('src/new.bench.ts > parse', AFTER_TIMES) },
        { id: 'src/old.bench.ts > parse', before: task('src/old.bench.ts > parse', BEFORE_TIMES) },
      ],
      failures: [],
    });
  });

  it('[HB-312-7] a median below 1 ms prints with four digits and a before median of 0 gives no ratio', async () => {
    const world = benchWorld((child) =>
      printed([
        { name: 'small', latency: child.side === 'before' ? 0.0005 : 0.00025 },
        { name: 'zero', latency: child.side === 'before' ? 0 : 1 },
      ]),
    );

    const benches = await measure(world.ports);

    expect(benches?.comparisons.map((item) => item.ratio)).toStrictEqual([0.5, undefined]);
    expect(reportOf(benches)).toContain(
      '- src/parse.bench.ts > small: before 0.0005000 ms (cv 0.0%), after 0.0002500 ms (cv 0.0%), ratio 0.50',
    );
  });

  it('[HB-13] the root of one side that cannot be listed is a named failure and the other side is measured', async () => {
    const world = benchWorld(quiet);

    const benches = await measure(closed(world.ports, [BEFORE.path]));

    expect(benches).toStrictEqual({
      comparisons: [{ id: PARSE_ID, after: task(PARSE_ID, AFTER_TIMES) }],
      failures: [{ path: '.', side: 'before', reason: 'the folder cannot be listed: EACCES' }],
    });
    expect(reportOf(benches)).toContain(
      '- . before: not measured: the folder cannot be listed: EACCES',
    );
  });

  it('[HB-312-8] the roots of both sides that cannot be listed give two failures and no process', async () => {
    const world = benchWorld(quiet);

    const benches = await measure(closed(world.ports, [BEFORE.path, AFTER.path]));

    expect(world.execCalls).toStrictEqual([]);
    expect(benches).toStrictEqual({
      comparisons: [],
      failures: [
        { path: '.', side: 'before', reason: 'the folder cannot be listed: EACCES' },
        { path: '.', side: 'after', reason: 'the folder cannot be listed: EACCES' },
      ],
    });
  });

  it('[HB-312-9] a nested folder that cannot be listed is named and the other files are measured', async () => {
    const world = benchWorld(quiet, [PARSE, 'src/shut/hidden.bench.ts']);

    const benches = await measure(closed(world.ports, [join(AFTER.path, 'src/shut')]));

    expect(benches?.failures).toStrictEqual([
      { path: 'src/shut', side: 'after', reason: 'the folder cannot be listed: EACCES' },
    ]);
    expect(benches?.comparisons.map((item) => item.id)).toStrictEqual([
      PARSE_ID,
      'src/shut/hidden.bench.ts > parse',
    ]);
  });

  it('[HB-14] a project with a LICENSE file and a bench file is measured and has no failure', async () => {
    const files = { LICENSE: 'MIT\n', 'src/parse.bench.ts': '' };
    const before = { path: await makeProject(files), gitSha: 'aaa1111' };
    const after = { path: await makeProject(files), gitSha: 'bbb2222' };
    const cwds: string[] = [];
    const exec: Ports['exec'] = {
      run: async (_command, _args, cwd) => {
        cwds.push(cwd);
        return Promise.resolve(printed([{ name: 'parse', latency: 2 }]));
      },
    };

    const benches = await valueOfOp(measureProjectBenches(before, after, { ...realPorts, exec }));

    expect(cwds).toHaveLength(10);
    expect(benches?.failures).toStrictEqual([]);
  });
});
