import { devNull } from 'node:os';
import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import type { LaneContext, LaneOutcome } from '../src/check/lanes.ts';
import { tscFindings, tscLane } from '../src/check/tsc.ts';
import type { Exec, ExecOptions, ExecResult, Fs, Ports } from '../src/ports.ts';
import { tscCommand } from '../src/repair.ts';
import type { CheckFinding, ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const CWD = '/p';
const ROOT = 'tsconfig.json';
const APP = 'tsconfig.app.json';
const STOP = new Error('stop now');

const PROJECT: ProjectInfo = {
  cwd: CWD,
  tsconfig: ROOT,
  packageJSON: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const CLEAN: ExecResult = { code: 0, stdout: '', stderr: '' };
const ASSIGN = "Type 'string' is not assignable to type 'number'.";
const FIX_TYPE = 'Fix the type error; the compiler is the source of truth.';
const FIX_CONFIG = 'Fix the tsconfig, then run the check again.';
const FIX_BUILD = 'Build the referenced projects with tsc --build, then run the check again.';
const NO_INPUTS = 'No inputs were found in config file.';

interface Call {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly options: ExecOptions | undefined;
}

type Answer = (config: string, options: ExecOptions | undefined) => Promise<ExecResult>;

interface Recorded {
  readonly ports: Ports;
  readonly calls: Call[];
  readonly compiled: () => readonly string[];
}

const answering =
  (results: Readonly<Record<string, ExecResult>> = {}): Answer =>
  async (config) =>
    Promise.resolve(results[config] ?? CLEAN);

function recorded(
  files: Readonly<Record<string, string>> = { [ROOT]: '{}' },
  answer: Answer = answering(),
): Recorded {
  const world = fakeWorld({
    files: Object.fromEntries(
      Object.entries(files).map(([path, text]) => [`${CWD}/${path}`, text]),
    ),
  });
  const calls: Call[] = [];
  const exec: Exec = {
    run: async (command, args, cwd, options) => {
      calls.push({ command, args, cwd, options });
      return answer(String(args.at(-1)), options);
    },
  };
  return {
    ports: { ...world.ports, exec },
    calls,
    compiled: () => calls.map((call) => String(call.args.at(-1))),
  };
}

const contextOf = (ports: Ports, project: ProjectInfo = PROJECT): LaneContext => ({
  project,
  ports,
  presets: [],
  airlockFolder: undefined,
});

const lane = (ports: Ports, project?: ProjectInfo): Op<LaneOutcome> =>
  tscLane.run(contextOf(ports, project));

const findingsOf = async (ports: Ports): Promise<readonly CheckFinding[]> =>
  (await valueOfOp(lane(ports))).findings;

async function refusal(target: Op<unknown>): Promise<string> {
  const ended = await run(target);
  return ended.kind === 'ok' ? 'no refusal' : errorMessage(causeOf(ended));
}

const printed = (stdout: string, code = 2): ExecResult => ({ code, stdout, stderr: '' });

const line = (file: string, at: string, code: number, text: string): string =>
  `${file}(${at}): error TS${String(code)}: ${text}`;

const typed = (
  file: string,
  at: readonly [number, number],
  code: number,
  text: string,
): CheckFinding => ({
  rule: `tsc/TS${String(code)}`,
  file,
  line: at[0],
  message: `${text} (column ${String(at[1])}). ${FIX_TYPE}`,
});

const fileless = (
  config: string,
  code: number,
  text: string,
  next: string = FIX_CONFIG,
): CheckFinding => ({ rule: `tsc/TS${String(code)}`, file: config, message: `${text} ${next}` });

const failed = (config: string, reason: string, output?: string): CheckFinding => {
  const first = output === undefined ? '' : ` First output line: ${output}.`;
  return {
    rule: 'tsc/failed',
    file: config,
    message: `The project was not type-checked: ${reason}.${first} Run tsc --noEmit -p ${config} to see the cause.`,
  };
};

const UNREADABLE_REFERENCES = 'the references of the config could not be read';

const referencing = (...paths: readonly string[]): string =>
  JSON.stringify({ files: [], references: paths.map((path) => ({ path })) });

const fromOutput = (cwd: string, ...lines: readonly string[]): readonly CheckFinding[] =>
  tscFindings(cwd, [{ config: ROOT, result: printed(lines.join('\n')) }]);

describe('the tsc lane reads the compiler output', () => {
  it('[CTL-01] a type error is a finding with its rule, file, line, text and column', async () => {
    const out = line('src/a.ts', '3,14', 2322, ASSIGN);
    const world = recorded(undefined, answering({ [ROOT]: printed(out) }));

    expect(await findingsOf(world.ports)).toStrictEqual([typed('src/a.ts', [3, 14], 2322, ASSIGN)]);
  });

  it('[CTL-02] continuation lines join their diagnostic and other lines are ignored', () => {
    const found = fromOutput(
      CWD,
      `${line('src/a.ts', '1,2', 2345, 'Argument at (1,7) is wrong.')}\r`,
      "  Type 'A' is not assignable to type 'B'.\r",
      "    Property 'x' is missing.\r",
      '\r',
      'Found 2 errors.\r',
      line('src/b.ts', '4,1', 2322, ASSIGN),
    );

    expect(found).toStrictEqual([
      typed(
        'src/a.ts',
        [1, 2],
        2345,
        "Argument at (1,7) is wrong. Type 'A' is not assignable to type 'B'. Property 'x' is missing.",
      ),
      typed('src/b.ts', [4, 1], 2322, ASSIGN),
    ]);
  });

  it('[CTL-03] an absolute path in the project becomes a project path', () => {
    const found = fromOutput(CWD, line('/p/src/deep/a.ts', '2,3', 2322, ASSIGN));

    expect(found).toStrictEqual([typed('src/deep/a.ts', [2, 3], 2322, ASSIGN)]);
  });

  it('[CTL-04] a diagnostic with no file is a finding on the tsconfig with no line', () => {
    const found = fromOutput(CWD, `error TS18003: ${NO_INPUTS}`);

    expect(found).toStrictEqual([fileless(ROOT, 18003, NO_INPUTS)]);
  });

  it('[CTL-05] a project that type-checks adds nothing', async () => {
    const world = recorded();

    expect(await valueOfOp(lane(world.ports))).toStrictEqual({
      findings: [],
      warnings: [],
      files: 0,
    });
    expect(world.compiled()).toStrictEqual([ROOT]);
  });

  it('[CTL-06] a failed compiler with no diagnostic is one finding with the reason', async () => {
    const result: ExecResult = { code: 3, stdout: '', stderr: 'Out of memory\nstack' };
    const world = recorded(undefined, answering({ [ROOT]: result }));
    const silent = recorded(undefined, answering({ [ROOT]: printed('', 1) }));

    expect(await findingsOf(world.ports)).toStrictEqual([
      failed(ROOT, 'tsc exited with code 3', 'Out of memory'),
    ]);
    expect(await findingsOf(silent.ports)).toStrictEqual([failed(ROOT, 'tsc exited with code 1')]);
  });

  it('[CTL-07] a timeout keeps the diagnostics and adds a finding', async () => {
    const result: ExecResult = {
      code: 0,
      stdout: line('src/a.ts', '1,1', 2322, ASSIGN),
      stderr: '',
      stopped: 'timeout',
    };
    const world = recorded(undefined, answering({ [ROOT]: result }));

    expect(await findingsOf(world.ports)).toStrictEqual([
      typed('src/a.ts', [1, 1], 2322, ASSIGN),
      failed(ROOT, 'tsc timed out after 300000 ms'),
    ]);
  });

  it('[CTL-08] an abort during the compiler run is one finding, never a clean lane', async () => {
    const controller = cancellation();
    const world = recorded(undefined, async () => {
      controller.abort(STOP);
      return Promise.reject(STOP);
    });

    const ended = await run(lane(world.ports), {}, { signal: controller.signal });

    expect(ended).toStrictEqual({
      kind: 'ok',
      value: { findings: [failed(ROOT, 'the check was stopped')], warnings: [], files: 0 },
    });
  });

  it('[CTL-09] a compiler that does not start rejects the lane', async () => {
    const world = recorded(undefined, async () => Promise.reject(new Error('no such program')));

    expect(await refusal(lane(world.ports))).toBe('no such program');
  });

  it('[CTL-10] a project with no tsconfig starts no process', async () => {
    const world = recorded({});

    expect(await valueOfOp(lane(world.ports))).toStrictEqual({
      findings: [],
      warnings: [],
      files: 0,
    });
    expect(world.calls).toStrictEqual([]);
  });

  it('[CTL-11] the compiler gets the flags, the tsconfig, the root, a timeout and a signal', async () => {
    const world = recorded();
    const compiler = await tscCommand(CWD);

    await valueOfOp(lane(world.ports));

    expect(
      world.calls.map(({ command, args, cwd, options }) => ({
        command,
        args,
        cwd,
        timeout: options?.timeout,
        maxBuffer: options?.maxBuffer,
        aborted: options?.signal?.aborted,
      })),
    ).toStrictEqual([
      {
        command: compiler.command,
        args: [
          ...compiler.args,
          '--noEmit',
          '--pretty',
          'false',
          '--incremental',
          '--tsBuildInfoFile',
          devNull,
          '--noCheck',
          'false',
          '--generateTrace',
          'null',
          '-p',
          ROOT,
        ],
        cwd: CWD,
        timeout: 300_000,
        maxBuffer: 67_108_864,
        aborted: false,
      },
    ]);
  });

  it('[CTL-12] findings are sorted by file, line, column and code, also from stderr', async () => {
    const result: ExecResult = {
      code: 2,
      stdout: [
        line('src/b.ts', '1,1', 1, 'e'),
        line('src/a.ts', '10,1', 1, 'd'),
        line('src/a.ts', '2,12', 1, 'c'),
        line('src/a.ts', '2,3', 10, 'b'),
      ].join('\n'),
      stderr: line('src/a.ts', '2,3', 2, 'a'),
    };
    const world = recorded(undefined, answering({ [ROOT]: result }));

    expect(await findingsOf(world.ports)).toStrictEqual([
      typed('src/a.ts', [2, 3], 2, 'a'),
      typed('src/a.ts', [2, 3], 10, 'b'),
      typed('src/a.ts', [2, 12], 1, 'c'),
      typed('src/a.ts', [10, 1], 1, 'd'),
      typed('src/b.ts', [1, 1], 1, 'e'),
    ]);
  });

  it('[CTL-13] an indented error line joins, and a warning or a late error text is ignored', () => {
    const found = fromOutput(
      CWD,
      line('src/a.ts', '1,1', 2322, ASSIGN),
      '  error TS99: nested.',
      'src/b.ts(9,9): warning TS1: careful.',
      'note: error TS2: not at the start.',
    );

    expect(found).toStrictEqual([typed('src/a.ts', [1, 1], 2322, `${ASSIGN} error TS99: nested.`)]);
  });

  it('[CTL-293-1] a quoted header in a message starts no second finding', () => {
    const quoted = `Type '"different"' is not assignable to type '"file.ts(1,7): error TS1234: nested"'.`;
    const messages = [quoted, 'at (1,7)', 'error TS1234: nested'];

    const located = messages.map((text) => fromOutput(CWD, line('src/a.ts', '1,14', 2322, text)));
    const noFile = fromOutput(CWD, `error TS18003: ${quoted}`);

    expect(located).toStrictEqual(messages.map((text) => [typed('src/a.ts', [1, 14], 2322, text)]));
    expect(noFile).toStrictEqual([fileless(ROOT, 18003, quoted)]);
  });

  it('[CTL-293-2] an indented quoted header stays in the open diagnostic', () => {
    const quoted =
      "Type 'different' is not assignable to type 'file.ts(1,7): error TS1234: nested'.";
    const next = line('src/b.ts', '4,8', 2345, 'Second.');
    const forms = [
      ['  ', ''],
      ['\t', ''],
      ['  ', '\r'],
      ['\t', '\r'],
    ] as const;
    const read = (first: string) =>
      forms.map(([indent, end]) =>
        fromOutput(CWD, `${first}${end}`, `${indent}${quoted}${end}`, `${next}${end}`),
      );
    const second = typed('src/b.ts', [4, 8], 2345, 'Second.');

    const located = read(line('src/a.ts', '3,14', 2322, 'Types differ.'));
    const noFile = read('error TS18003: Types differ.');

    expect(located).toStrictEqual(
      forms.map(() => [typed('src/a.ts', [3, 14], 2322, `Types differ. ${quoted}`), second]),
    );
    expect(noFile).toStrictEqual(
      forms.map(() => [second, fileless(ROOT, 18003, `Types differ. ${quoted}`)]),
    );
  });
});

describe('the tsc lane reads the project and its ports', () => {
  it('[CTL-14] a failed exists check of the tsconfig rejects the lane and starts no process', async () => {
    const world = recorded();
    const fs: Fs = { ...world.ports.fs, exists: async () => Promise.reject(new Error('EACCES')) };

    expect(await refusal(lane({ ...world.ports, fs }))).toBe('EACCES');
    expect(world.calls).toStrictEqual([]);
  });

  it('[CTL-15] an answer of exists that is no boolean rejects the lane and starts no process', async () => {
    const answers: readonly unknown[] = [undefined, null, 0, 'false'];
    const world = recorded();

    const refused: string[] = [];
    for (const answer of answers) {
      const fs: Fs = Object.assign(
        { ...world.ports.fs },
        { exists: async (): Promise<unknown> => Promise.resolve(answer) },
      );
      refused.push(await refusal(lane({ ...world.ports, fs })));
    }

    const message = 'fs.exists gave no boolean for /p/tsconfig.json';
    expect(refused).toStrictEqual([message, message, message, message]);
    expect(world.calls).toStrictEqual([]);
  });

  it('[CTL-16] an output that is no text rejects the lane, never a clean pass', async () => {
    const broken = async (part: 'stdout' | 'stderr', value: unknown): Promise<string> => {
      const result: ExecResult = Object.assign({ ...CLEAN }, { [part]: value });
      return refusal(lane(recorded(undefined, answering({ [ROOT]: result })).ports));
    };

    const refused = [await broken('stdout', undefined), await broken('stderr', 7)];

    const message = 'exec.run gave no text for the output of tsc';
    expect(refused).toStrictEqual([message, message]);
  });

  it('[CTL-17] the project is read once, also through a proxy whose value changes', async () => {
    const out = [`error TS18003: ${NO_INPUTS}`, line('/p/src/a.ts', '1,1', 2322, ASSIGN)];
    const world = recorded(undefined, answering({ [ROOT]: printed(out.join('\n')) }));
    let cwdReads = 0;
    let configReads = 0;
    const project = new Proxy(PROJECT, {
      get: (target, key) => {
        if (key === 'cwd') {
          cwdReads += 1;
          return cwdReads === 1 ? CWD : '/other';
        }
        if (key === 'tsconfig') {
          configReads += 1;
          return configReads === 1 ? ROOT : 'other.json';
        }
        const value: unknown = Reflect.get(target, key);
        return value;
      },
    });

    const outcome = await valueOfOp(lane(world.ports, project));

    expect(outcome.findings).toStrictEqual([
      typed('src/a.ts', [1, 1], 2322, ASSIGN),
      fileless(ROOT, 18003, NO_INPUTS),
    ]);
    expect(world.compiled()).toStrictEqual([ROOT]);
    expect([cwdReads, configReads]).toStrictEqual([1, 1]);
  });

  it('[CTL-18] a getter of the project that throws rejects the lane and starts no process', async () => {
    const world = recorded();
    const broken = async (key: 'cwd' | 'tsconfig'): Promise<string> => {
      const project: ProjectInfo = Object.defineProperty({ ...PROJECT }, key, {
        get: () => panic(new Error(`no ${key}`)),
      });
      return refusal(lane(world.ports, project));
    };

    const refused = [await broken('cwd'), await broken('tsconfig')];

    expect(refused).toStrictEqual(['no cwd', 'no tsconfig']);
    expect(world.calls).toStrictEqual([]);
  });
});

describe('the tsc lane names files as project paths', () => {
  it('[CTL-19] a path with a space becomes a project path', () => {
    const found = fromOutput('/my p', line('/my p/src/a b.ts', '1,1', 2322, ASSIGN));

    expect(found).toStrictEqual([typed('src/a b.ts', [1, 1], 2322, ASSIGN)]);
  });

  it('[CTL-20] a path inside a Windows project becomes a project path', () => {
    const found = fromOutput(
      'C:\\proj',
      line('C:\\proj\\src\\a.ts', '1,1', 1, 'a'),
      line('c:\\PROJ\\src\\b.ts', '1,1', 1, 'b'),
      line('C:/proj/src/c.ts', '1,1', 1, 'c'),
      line('src\\d.ts', '1,1', 1, 'd'),
    );

    expect(found).toStrictEqual([
      typed('src/a.ts', [1, 1], 1, 'a'),
      typed('src/b.ts', [1, 1], 1, 'b'),
      typed('src/c.ts', [1, 1], 1, 'c'),
      typed('src/d.ts', [1, 1], 1, 'd'),
    ]);
  });

  it('[CTL-21] a path on a foreign drive stays, and a sibling folder is no project path', () => {
    const windows = fromOutput(
      'C:\\proj',
      line('D:\\x\\a.ts', '1,1', 1, 'a'),
      line('C:\\proj2\\a.ts', '1,1', 1, 'b'),
    );
    const posix = fromOutput(
      CWD,
      line('C:\\x\\a.ts', '1,1', 1, 'c'),
      line('/p2/a.ts', '1,1', 1, 'd'),
    );

    expect(windows).toStrictEqual([
      typed('../proj2/a.ts', [1, 1], 1, 'b'),
      typed('D:\\x\\a.ts', [1, 1], 1, 'a'),
    ]);
    expect(posix).toStrictEqual([
      typed('../p2/a.ts', [1, 1], 1, 'd'),
      typed('C:\\x\\a.ts', [1, 1], 1, 'c'),
    ]);
  });
});

describe('the tsc lane checks each referenced project', () => {
  it('[CTL-22] each referenced config is compiled once, through every level', async () => {
    const world = recorded({
      [ROOT]: JSON.stringify({
        include: ['src'],
        references: [{ path: `./${APP}` }, { path: './lib' }],
      }),
      [APP]: referencing('./nested/tsconfig.n.json'),
      'lib/tsconfig.json': '{}',
      'nested/tsconfig.n.json': '{}',
    });

    expect(await findingsOf(world.ports)).toStrictEqual([]);
    expect(world.compiled()).toStrictEqual([
      ROOT,
      APP,
      'lib/tsconfig.json',
      'nested/tsconfig.n.json',
    ]);
  });

  it('[CTL-23] a cycle and a project that is named twice are compiled once', async () => {
    const world = recorded({
      [ROOT]: referencing(`./${APP}`, APP, './lib', './lib/tsconfig.json'),
      [APP]: referencing(`./${ROOT}`),
      'lib/tsconfig.json': referencing(`../${APP}`),
    });

    expect(await findingsOf(world.ports)).toStrictEqual([]);
    expect(world.compiled()).toStrictEqual([ROOT, APP, 'lib/tsconfig.json']);
  });

  it('[CTL-24] a missing referenced config is a finding and the other configs are compiled', async () => {
    const world = recorded({
      [ROOT]: referencing('./missing.json', `./${APP}`),
      [APP]: '{}',
    });

    expect(await findingsOf(world.ports)).toStrictEqual([
      failed('missing.json', 'the config could not be read (ENOENT: /p/missing.json)'),
    ]);
    expect(world.compiled()).toStrictEqual([ROOT, APP]);
  });

  it('[CTL-25] comments, a trailing comma and a byte order mark are read, and a base gives no references', async () => {
    const world = recorded({
      [ROOT]: `\uFEFF{\n  // the app\n  "references": [{ "path": "./${APP}" },],\n}\n`,
      [APP]: JSON.stringify({ extends: './base.json', references: null }),
      'base.json': referencing('./other.json'),
      'other.json': '{}',
    });

    expect(await findingsOf(world.ports)).toStrictEqual([]);
    expect(world.compiled()).toStrictEqual([ROOT, APP]);
  });

  it('[CTL-26] references that cannot be read are a finding, never a clean pass', async () => {
    const forms: readonly string[] = [
      '{ "references": 1 }',
      '{ "references": [{ "path": 1 }] }',
      '{ "references": [null] }',
      '{',
      '[]',
    ];

    const seen: unknown[] = [];
    for (const text of forms) {
      const world = recorded({ [ROOT]: text });
      seen.push([text, await findingsOf(world.ports), world.compiled()]);
    }

    expect(seen).toStrictEqual(
      forms.map((text) => [text, [failed(ROOT, UNREADABLE_REFERENCES)], [ROOT]]),
    );
  });

  it('[CTL-27] one error of two configs is one finding, and a file-less error stands on its config', async () => {
    const shared = line('src/a.ts', '1,1', 2322, ASSIGN);
    const out = printed([shared, `error TS18003: ${NO_INPUTS}`].join('\n'));
    const world = recorded(
      { [ROOT]: referencing(`./${APP}`), [APP]: '{}' },
      answering({ [ROOT]: out, [APP]: out }),
    );

    expect(await findingsOf(world.ports)).toStrictEqual([
      typed('src/a.ts', [1, 1], 2322, ASSIGN),
      fileless(APP, 18003, NO_INPUTS),
      fileless(ROOT, 18003, NO_INPUTS),
    ]);
  });

  it('[CTL-28] a timeout of one config is a finding and the next config is compiled', async () => {
    const world = recorded(
      { [ROOT]: referencing(`./${APP}`), [APP]: '{}' },
      answering({
        [ROOT]: { ...CLEAN, stopped: 'timeout' },
        [APP]: printed(line('src/a.ts', '1,1', 2322, ASSIGN)),
      }),
    );

    expect(await findingsOf(world.ports)).toStrictEqual([
      typed('src/a.ts', [1, 1], 2322, ASSIGN),
      failed(ROOT, 'tsc timed out after 300000 ms'),
    ]);
    expect(world.compiled()).toStrictEqual([ROOT, APP]);
  });

  it('[CTL-29] an abort keeps the earlier findings and starts no further compiler', async () => {
    const controller = cancellation();
    const world = recorded(
      { [ROOT]: referencing(`./${APP}`, './last.json'), [APP]: '{}', 'last.json': '{}' },
      async (config) => {
        if (config === ROOT) return printed(line('src/a.ts', '1,1', 2322, ASSIGN));
        controller.abort(STOP);
        return Promise.reject(STOP);
      },
    );

    const ended = await run(lane(world.ports), {}, { signal: controller.signal });

    expect(ended.kind === 'ok' ? ended.value.findings : ended.kind).toStrictEqual([
      typed('src/a.ts', [1, 1], 2322, ASSIGN),
      failed(APP, 'the check was stopped'),
    ]);
    expect(world.compiled()).toStrictEqual([ROOT, APP]);
  });

  it('[CTL-30] a referenced project that is not built says to build it', async () => {
    const text = "Output file '/p/a/dist/a.d.ts' has not been built.";
    const out = [line('src/b.ts', '1,19', 6305, text), `error TS6305: ${text}`];
    const world = recorded(undefined, answering({ [ROOT]: printed(out.join('\n')) }));

    expect(await findingsOf(world.ports)).toStrictEqual([
      {
        rule: 'tsc/TS6305',
        file: 'src/b.ts',
        line: 1,
        message: `${text} (column 19). ${FIX_BUILD}`,
      },
      fileless(ROOT, 6305, text, FIX_BUILD),
    ]);
  });

  it('[CTL-31] a config that exists and cannot be read is a finding and starts no process', async () => {
    const rejected = recorded();
    const noText = recorded();
    const rejecting: Fs = {
      ...rejected.ports.fs,
      readText: async () => Promise.reject(new Error('EACCES')),
    };
    const empty: Fs = Object.assign(
      { ...noText.ports.fs },
      { readText: async (): Promise<unknown> => Promise.resolve(undefined) },
    );

    const first = await findingsOf({ ...rejected.ports, fs: rejecting });
    const second = await findingsOf({ ...noText.ports, fs: empty });

    expect(first).toStrictEqual([failed(ROOT, 'the config could not be read (EACCES)')]);
    const start = 'The project was not type-checked: the config could not be read (';
    expect(
      second.map(({ rule, file, message }) => [rule, file, message.startsWith(start)]),
    ).toStrictEqual([['tsc/failed', ROOT, true]]);
    expect([...rejected.calls, ...noText.calls]).toStrictEqual([]);
  });
});
