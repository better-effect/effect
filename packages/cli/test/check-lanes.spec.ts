import { devNull } from 'node:os';
import { causeOf, op, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, formatFinding, runCheckCommand } from '../src/check.ts';
import type { CheckOptions } from '../src/check.ts';
import { LANE_IDS_MESSAGE, runLanes } from '../src/check/lanes.ts';
import type { CheckLane, LaneContext, LaneId, LaneOutcome } from '../src/check/lanes.ts';
import { tscLane } from '../src/check/tsc.ts';
import { nodeExec } from '../src/node-host.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding, ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  listDir,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

const CWD = '/p';
const STOP = new Error('stop now');

const PROJECT: ProjectInfo = {
  cwd: CWD,
  tsconfig: 'tsconfig.json',
  packageJSON: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const ASSIGN = "Type 'string' is not assignable to type 'number'.";
const TYPE_LINE = `src/a.ts(2,14): error TS2322: ${ASSIGN}`;
const TYPE_FINDING: CheckFinding = {
  rule: 'tsc/TS2322',
  file: 'src/a.ts',
  line: 2,
  message: `${ASSIGN} (column 14). Fix the type error; the compiler is the source of truth.`,
};

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
const PLAIN_PACKAGE = JSON.stringify({ name: 'fixture' });
const OPTIONS: CheckOptions = { strict: false, json: false, duplicates: false };

const fakeContext = (ports?: Ports): LaneContext => ({
  project: PROJECT,
  ports: ports ?? fakeWorld({ files: { [`${CWD}/tsconfig.json`]: '{}' } }).ports,
  presets: [],
  airlockFolder: undefined,
});

const outcome = (name: string): LaneOutcome => ({
  findings: [{ rule: name, file: `${name}.ts`, message: name }],
  warnings: [],
  files: name.length,
});

type LaneBody = (signal: AbortSignal, untilAborted: () => Promise<void>) => Promise<LaneOutcome>;

const LONG_WAIT = 60_000;

const laneOf = (id: LaneId, body: LaneBody): CheckLane => ({
  id,
  run: () =>
    op('fakeLane')(async (ctx): Promise<LaneOutcome> =>
      body(ctx.signal, async () => {
        await ctx.sleep(LONG_WAIT, { signal: ctx.signal });
      }),
    ),
});

async function drained(ticks: number): Promise<void> {
  if (ticks === 0) return;
  await Promise.resolve();
  return drained(ticks - 1);
}

const counted = (id: LaneId, started: string[]): CheckLane =>
  laneOf(id, async () => {
    started.push(id);
    return Promise.resolve(outcome(id));
  });

async function ending(target: Op<unknown>, signal?: AbortSignal): Promise<readonly unknown[]> {
  const ended = await run(target, {}, signal === undefined ? {} : { signal });
  return ended.kind === 'ok' ? [ended.kind] : [ended.kind, causeOf(ended)];
}

async function refusal(target: Op<unknown>): Promise<string> {
  const ended = await run(target);
  return ended.kind === 'ok' ? 'no refusal' : errorMessage(causeOf(ended));
}

function compiling(answer: () => Promise<ExecResult>): {
  readonly ports: Ports;
  readonly compiles: string[];
} {
  const compiles: string[] = [];
  const exec: Exec = {
    run: async (command, args, cwd, options) => {
      if (args[0]?.endsWith('run-jscpd.js') === true) return NO_DUPLICATE_SCAN;
      if (!args.includes('--noEmit')) return nodeExec.run(command, args, cwd, options);
      compiles.push(String(args.at(-1)));
      return answer();
    },
  };
  return { ports: { ...realPorts, exec }, compiles };
}

const typeError = async (): Promise<ExecResult> =>
  Promise.resolve({ code: 2, stdout: TYPE_LINE, stderr: '' });

const lintProject = async (): Promise<string> =>
  makeProject({
    'package.json': JSON.stringify({
      name: 'fixture',
      dependencies: { '@effect/platform': '1.0.0' },
    }),
    'src/a.ts': LATE_SOURCE,
  });

const QUOTED_HEADER = 'file.ts(1,7): error TS1234: nested';

const sourceFor = (shape: string): string => {
  if (shape === 'quoted') return `export const message: '${QUOTED_HEADER}' = 'different';\n`;
  if (shape === 'clean') return 'export const count: number = 1;\n';
  return "export const count: number = 'one';\n";
};

async function configuredProject(
  shape: string,
  options: Readonly<Record<string, unknown>>,
): Promise<string> {
  const referenced = shape === 'base' || shape === 'reference' || shape === 'sentinel';
  const inherited = shape === 'base' || shape === 'sentinel';
  const compilerOptions = {
    strict: true,
    composite: true,
    target: 'es2023',
    types: [],
    ...options,
  };
  const app = JSON.stringify({
    ...(inherited ? { extends: './base.json' } : { compilerOptions }),
    include: ['src'],
  });
  const root = JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] });
  return makeProject({
    'package.json': PLAIN_PACKAGE,
    'tsconfig.json': referenced ? root : app,
    ...(referenced ? { 'tsconfig.app.json': app } : {}),
    ...(inherited ? { 'base.json': JSON.stringify({ compilerOptions }) } : {}),
    ...(shape === 'sentinel' ? { 'trace-out/trace.json': 'keep' } : {}),
    'src/a.ts': sourceFor(shape),
  });
}

const CONFIGURED_CASES = [
  ['[LN-293-1] noCheck on the root config is overridden', 'root', { noCheck: true }],
  ['[LN-293-2] noCheck on a referenced config is overridden', 'reference', { noCheck: true }],
  ['[LN-293-3] noCheck in an extended base is overridden', 'base', { noCheck: true }],
  [
    '[LN-293-4] generateTrace on the root config writes nothing',
    'root',
    { generateTrace: './trace-out' },
  ],
  [
    '[LN-293-5] generateTrace on a referenced config writes nothing',
    'reference',
    { generateTrace: './trace-out' },
  ],
  [
    '[LN-293-6] generateTrace in an extended base writes nothing',
    'base',
    { generateTrace: './trace-out' },
  ],
  [
    '[LN-293-7] both inherited options leave an existing trace file as it is',
    'sentinel',
    { noCheck: true, generateTrace: './trace-out' },
  ],
  ['[LN-293-8] a quoted header stays in the message of one finding', 'quoted', {}],
  [
    '[LN-293-9] a clean project with both options writes nothing',
    'clean',
    { noCheck: true, generateTrace: './trace-out' },
  ],
] as const;

afterAll(cleanupProjects);

describe('the lane runner', () => {
  it('[LN-01] the lanes run together and the results keep the lane order', async () => {
    const second = Promise.withResolvers<string>();
    const lanes = [
      laneOf('eslint', async () => outcome(await second.promise)),
      laneOf('tsc', async () => {
        second.resolve('first');
        return Promise.resolve(outcome('second'));
      }),
    ];

    expect(await valueOfOp(runLanes(lanes, fakeContext()))).toStrictEqual([
      { id: 'eslint', outcome: outcome('first') },
      { id: 'tsc', outcome: outcome('second') },
    ]);
  });

  it('[LN-02] no lanes give no results', async () => {
    expect(await valueOfOp(runLanes([], fakeContext()))).toStrictEqual([]);
  });

  it('[LN-03] an abort during the compiler run ends the run as aborted after a finished lint lane', async () => {
    const controller = cancellation();
    const linted = Promise.withResolvers<undefined>();
    const world = fakeWorld({ files: { [`${CWD}/tsconfig.json`]: '{}' } });
    const exec: Exec = {
      run: async () => {
        await linted.promise;
        await drained(100);
        controller.abort(STOP);
        return Promise.reject(STOP);
      },
    };
    const lint = laneOf('eslint', async () => {
      linted.resolve(undefined);
      return Promise.resolve(outcome('lint'));
    });

    const ended = await ending(
      runLanes([lint, tscLane], fakeContext({ ...world.ports, exec })),
      controller.signal,
    );

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[LN-04] a lane that rejects rejects the run', async () => {
    const running = Promise.withResolvers<AbortSignal>();
    const lanes = [
      laneOf('eslint', async () => {
        await running.promise;
        return panic(new Error('lint broke'));
      }),
      laneOf('tsc', async (signal, untilAborted) => {
        running.resolve(signal);
        await untilAborted();
        return outcome('tsc');
      }),
    ];

    expect(await refusal(runLanes(lanes, fakeContext()))).toBe('lint broke');
    expect((await running.promise).aborted).toBe(true);
  });

  it(
    '[LN-05] a compiler that does not start ends the command with exit code 7',
    async () => {
      const dir = await makeProject({ 'package.json': PLAIN_PACKAGE, 'src/a.ts': LATE_SOURCE });
      const exec: Exec = {
        run: async (_command, args) => {
          if (args.includes('--noEmit')) return Promise.reject(new Error('no such program'));
          return Promise.resolve(NO_DUPLICATE_SCAN);
        },
      };

      const ran = await valueOfOp(
        runCheckCommand([], await projectInfo(dir), { ...realPorts, exec }),
      );

      expect(ran).toStrictEqual({
        exitCode: 7,
        lines: ['better-effect check: internal error: no such program'],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-4454-1] an abort during the compiler run ends the command as aborted',
    async () => {
      const dir = await makeProject({ 'package.json': PLAIN_PACKAGE, 'src/a.ts': LATE_SOURCE });
      const controller = cancellation();
      const exec: Exec = {
        run: async (_command, args) => {
          if (!args.includes('--noEmit')) return Promise.resolve(NO_DUPLICATE_SCAN);
          controller.abort(STOP);
          return Promise.reject(STOP);
        },
      };
      const command = runCheckCommand([], await projectInfo(dir), { ...realPorts, exec });

      const ended = await ending(command, controller.signal);

      expect(ended).toStrictEqual(['aborted', STOP]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[LN-11] a check that is aborted before it starts runs no lane', async () => {
    const controller = cancellation();
    controller.abort(STOP);
    const started: string[] = [];
    const lanes = [counted('eslint', started), counted('tsc', started)];

    const ended = await ending(runLanes(lanes, fakeContext()), controller.signal);

    expect(ended).toStrictEqual(['aborted', STOP]);
    expect(started).toStrictEqual([]);
  });

  it('[LN-12] an abort during the tsconfig read ends the run as aborted', async () => {
    const controller = cancellation();
    const world = fakeWorld({ files: { [`${CWD}/tsconfig.json`]: '{}' } });
    const fs: Ports['fs'] = {
      ...world.ports.fs,
      readText: async (path) => {
        controller.abort(STOP);
        return world.ports.fs.readText(path);
      },
    };
    const context = fakeContext({ ...world.ports, fs, exec: nodeExec });

    const ended = await ending(runLanes([tscLane], context), controller.signal);

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[LN-13] an unknown lane id or the same id twice is refused before a lane starts', async () => {
    const started: string[] = [];
    const unknown: CheckLane = Object.assign({ ...counted('tsc', started) }, { id: 'rslint' });
    const twice = [counted('eslint', started), counted('eslint', started)];
    const strange = [counted('eslint', started), unknown];

    const refused = [
      await refusal(runLanes(twice, fakeContext())),
      await refusal(runLanes(strange, fakeContext())),
    ];

    expect(refused).toStrictEqual([LANE_IDS_MESSAGE, LANE_IDS_MESSAGE]);
    expect(started).toStrictEqual([]);
  });

  it('[LN-14] each lane is read once, and a lane that cannot be read starts no lane', async () => {
    const started: string[] = [];
    const reads: (string | symbol)[] = [];
    const watched = new Proxy(counted('tsc', started), {
      get: (target, key) => {
        reads.push(key);
        const value: unknown = Reflect.get(target, key);
        return value;
      },
    });
    const broken: CheckLane = Object.defineProperty({ ...counted('tsc', started) }, 'run', {
      get: () => panic(new Error('no run')),
    });

    const results = await valueOfOp(runLanes([watched], fakeContext()));
    const refused = await refusal(runLanes([counted('eslint', started), broken], fakeContext()));

    expect(results).toStrictEqual([{ id: 'tsc', outcome: outcome('tsc') }]);
    expect(reads.map(String).toSorted()).toStrictEqual(['id', 'run']);
    expect(refused).toBe('no run');
    expect(started).toStrictEqual(['tsc']);
  });

  it('[LN-15] an abort reaches every lane that still runs', async () => {
    const controller = cancellation();
    const signals: AbortSignal[] = [];
    const waiting = (id: LaneId): CheckLane =>
      laneOf(id, async (signal, untilAborted) => {
        signals.push(signal);
        if (signals.length === 2) controller.abort(STOP);
        await untilAborted();
        return outcome(id);
      });

    const ended = await ending(
      runLanes([waiting('eslint'), waiting('tsc')], fakeContext()),
      controller.signal,
    );

    expect(ended).toStrictEqual(['aborted', STOP]);
    expect(signals.map((signal) => signal.aborted)).toStrictEqual([true, true]);
  });
});

describe('check with the compiler lane', () => {
  it(
    '[LN-06] typecheck adds the compiler findings after the unchanged lint findings',
    async () => {
      const project = await projectInfo(await lintProject());
      const { ports } = compiling(typeError);

      const off = await valueOfOp(check(project, OPTIONS, ports));
      const on = await valueOfOp(check(project, { ...OPTIONS, typecheck: true }, ports));

      expect(off.findings.map((found) => found.rule)).toStrictEqual([
        '@better-effect/no-effect-import',
        'CK-02',
      ]);
      expect(on.findings).toStrictEqual([off.findings[0], TYPE_FINDING, off.findings[1]]);
      expect(on.warnings).toStrictEqual(off.warnings);
      expect(on.progress).toStrictEqual(off.progress);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-07] [regression] a check with no typecheck option starts no compiler',
    async () => {
      const project = await projectInfo(await lintProject());
      const { ports, compiles } = compiling(typeError);

      const plain = await valueOfOp(check(project, OPTIONS, ports));
      const refused = await valueOfOp(check(project, { ...OPTIONS, typecheck: false }, ports));

      const rules = ['@better-effect/no-effect-import', 'CK-02'];
      expect(plain.findings.map((found) => found.rule)).toStrictEqual(rules);
      expect(refused.findings.map((found) => found.rule)).toStrictEqual(rules);
      expect(compiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-08] every output format of the command holds the compiler finding',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/a.ts': 'export const count = 1;\n',
      });
      const project = await projectInfo(dir);
      const { ports } = compiling(typeError);

      const text = await valueOfOp(runCheckCommand([], project, ports));
      const json = await valueOfOp(runCheckCommand(['--format=json'], project, ports));
      const agent = await valueOfOp(runCheckCommand(['--format=agent'], project, ports));

      expect(text.lines[0]).toBe(formatFinding(TYPE_FINDING));
      expect(text.lines.at(-1)).toBe('1 errors, 1 warnings, 0 autofixable.');
      expect(json.lines).toStrictEqual([
        JSON.stringify({ presets: ['strict'], findings: [TYPE_FINDING] }),
      ]);
      expect(agent.lines[0]).toBe(formatFinding(TYPE_FINDING));
      expect([text.exitCode, json.exitCode, agent.exitCode]).toStrictEqual([1, 1, 1]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-09] the real compiler reports the type error of a project',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/a.ts': "export const count: number = 'one';\n",
      });

      const result = await valueOfOp(
        check(await projectInfo(dir), { ...OPTIONS, typecheck: true }, realPorts),
      );

      expect(result.findings).toStrictEqual([
        {
          rule: 'tsc/TS2322',
          file: 'src/a.ts',
          line: 1,
          message: `${ASSIGN} (column 14). Fix the type error; the compiler is the source of truth.`,
        },
      ]);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-16] the real compiler checks a referenced project and writes no file',
    async () => {
      const app = JSON.stringify({
        compilerOptions: { composite: true, strict: true, target: 'es2023', types: [] },
        include: ['src'],
      });
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'tsconfig.app.json': app,
        'src/a.ts': "export const count: number = 'one';\n",
      });
      const root = JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] });
      await realPorts.fs.writeText(`${dir}/tsconfig.json`, root);
      const before = await listDir(dir, '.');

      const ran = await valueOfOp(
        tscLane.run({
          project: await projectInfo(dir),
          ports: realPorts,
          presets: [],
          airlockFolder: undefined,
        }),
      );

      expect(ran.findings).toStrictEqual([
        {
          rule: 'tsc/TS2322',
          file: 'src/a.ts',
          line: 1,
          message: `${ASSIGN} (column 14). Fix the type error; the compiler is the source of truth.`,
        },
      ]);
      expect(await listDir(dir, '.')).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [title, shape, options] of CONFIGURED_CASES) {
    it(
      title,
      async () => {
        const dir = await configuredProject(shape, options);
        const before = await listDir(dir, '.');

        const result = await valueOfOp(
          check(await projectInfo(dir), { ...OPTIONS, typecheck: true }, realPorts),
        );

        const text =
          shape === 'quoted'
            ? `Type '"different"' is not assignable to type '"${QUOTED_HEADER}"'.`
            : ASSIGN;
        const expected =
          shape === 'clean'
            ? []
            : [
                {
                  rule: 'tsc/TS2322',
                  file: 'src/a.ts',
                  line: 1,
                  message: `${text} (column 14). Fix the type error; the compiler is the source of truth.`,
                },
              ];
        expect([result.exitCode, result.findings, await listDir(dir, '.')]).toStrictEqual([
          shape === 'clean' ? 0 : 1,
          expected,
          before,
        ]);
        if (shape === 'sentinel') {
          expect(await listDir(dir, 'trace-out')).toStrictEqual(['trace.json']);
          expect(await realPorts.fs.readText(`${dir}/trace-out/trace.json`)).toBe('keep');
        }
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[LN-293-10] an older selected compiler gets only the options that it supports',
    async () => {
      for (const [version, overrides] of [
        ['4.0.8', []],
        ['5.5.4', ['--generateTrace', 'null']],
        ['5.6.3', ['--noCheck', 'false', '--generateTrace', 'null']],
      ] as const) {
        const dir = await makeProject({
          'package.json': PLAIN_PACKAGE,
          'node_modules/typescript/package.json': JSON.stringify({ name: 'typescript', version }),
          'node_modules/typescript/bin/tsc': '',
        });
        const calls: string[][] = [];
        const exec: Exec = {
          run: async (_command, args) => {
            calls.push(args.slice(1));
            return Promise.resolve({ code: 0, stdout: '', stderr: '' });
          },
        };

        await valueOfOp(
          tscLane.run({
            project: await projectInfo(dir),
            ports: { ...realPorts, exec },
            presets: [],
            airlockFolder: undefined,
          }),
        );

        expect(calls).toStrictEqual([
          [
            '--noEmit',
            '--pretty',
            'false',
            '--incremental',
            '--tsBuildInfoFile',
            devNull,
            ...overrides,
            '-p',
            'tsconfig.json',
          ],
        ]);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-293-11] the airlock check also leaves no trace directory with the lane on',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'tsconfig.json': JSON.stringify({
          compilerOptions: {
            noCheck: true,
            generateTrace: './trace-out',
            target: 'es2023',
            types: [],
          },
          include: ['src', 'airlocks'],
        }),
        'src/a.ts': 'export const count = 1;\n',
        'airlocks/http.ts': [
          "export type HttpError = { readonly kind: 'timeout' };",
          "export const classify = (): HttpError | { readonly kind: 'other' } => ({ kind: 'other' });",
          '',
        ].join('\n'),
      });
      const before = await listDir(dir, '.');

      const result = await valueOfOp(
        check(await projectInfo(dir), { ...OPTIONS, typecheck: true }, realPorts),
      );

      expect([
        result.exitCode,
        result.findings.filter((entry) => entry.rule === 'CK-06').map((entry) => entry.file),
        await listDir(dir, '.'),
        await listDir(dir, 'airlocks'),
      ]).toStrictEqual([1, ['airlocks/http.ts'], before, ['http.ts']]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LN-293-12] the real compiler quotes a header on an indented line of one finding',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/a.ts': [
          "const source: { readonly a: 'different' } = { a: 'different' };",
          `export const message: { readonly a: '${QUOTED_HEADER}' } = source;`,
          '',
        ].join('\n'),
      });

      const result = await valueOfOp(
        check(await projectInfo(dir), { ...OPTIONS, typecheck: true }, realPorts),
      );

      const text = [
        `Type '{ readonly a: "different"; }' is not assignable to type '{ readonly a: "${QUOTED_HEADER}"; }'.`,
        "Types of property 'a' are incompatible.",
        `Type '"different"' is not assignable to type '"${QUOTED_HEADER}"'.`,
      ].join(' ');
      expect(result.findings).toStrictEqual([
        {
          rule: 'tsc/TS2322',
          file: 'src/a.ts',
          line: 2,
          message: `${text} (column 14). Fix the type error; the compiler is the source of truth.`,
        },
      ]);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
