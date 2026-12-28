import type { ValueOf } from '@better-effect/core';
import { appendFile, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { parseCheckArgs, runCheckCommand } from '../src/check.ts';
import type { CheckFixHooks, FileEdit, FixContext, FixGenerator } from '../src/check/fix.ts';
import { nodeFs } from '../src/node-host.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  FIXTURE_TSCONFIG,
  cleanupProjects,
  failingWritePorts,
  listDir,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const FIXED = DURATION_SOURCE.replace("'5 seconds'", '5_000');
const USER_EDIT = '// user edit\n';
const B_SOURCE = 'export const b = 1;\n';
const DURATION_RULE = '@better-effect/no-duration-string';
const INTERNAL = 'better-effect check: internal error: ';

const quietExec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const quiet: Ports = { ...realPorts, exec: quietExec };

const folders: string[] = [];

afterAll(async () => {
  await cleanupProjects();
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function durationProject(extra: Readonly<Record<string, string>> = {}): Promise<string> {
  return makeProject({ 'package.json': PACKAGE, 'src/a.ts': DURATION_SOURCE, ...extra });
}

async function run(
  dir: string,
  args: readonly string[],
  hooks: CheckFixHooks = {},
  ports: Ports = quiet,
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  return valueOfOp(runCheckCommand(args, await projectInfo(dir), ports, hooks));
}

const source = async (dir: string): Promise<string> => readFileText(dir, 'src/a.ts');

function generator(
  id: string,
  generate: (context: FixContext) => Promise<readonly FileEdit[]>,
): FixGenerator {
  return { id, generate };
}

function rewriting(id: string, file: string, change: (text: string) => string): FixGenerator {
  return generator(id, async ({ read }) => [{ file, text: change((await read(file)) ?? '') }]);
}

const stamp = rewriting('stamp', 'src/a.ts', (text) => `${text}// stamped\n`);
const silent = generator('silent', async () => Promise.resolve([]));

function asking(
  answer: string,
  before: () => Promise<void> = async () => Promise.resolve(),
): { readonly questions: string[]; readonly hooks: CheckFixHooks } {
  const questions: string[] = [];
  const ask = async (question: string): Promise<string> => {
    questions.push(question);
    await before();
    return answer;
  };
  return { questions, hooks: { interaction: { interactive: true, ask } } };
}

const changedLine = (file: string): string =>
  `check --fix: ${file} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`;

const PENDING = 'src/deep/b.ts';
const pend = rewriting('pend', PENDING, (text) => `${text}// pending\n`);

async function runWhileFolderGoes(
  dir: string,
  replace: (folder: string) => Promise<void> = async () => Promise.resolve(),
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  const folder = join(dir, 'src', 'deep');
  const { hooks } = asking('y', async () => {
    await rm(folder, { recursive: true });
    await replace(folder);
  });
  return run(dir, ['--fix'], { ...hooks, generators: [pend] });
}

describe('check --fix [Q35] [Q37] [DL-49]', () => {
  const ACCEPTED: readonly (readonly [readonly string[], object])[] = [
    [['--fix'], { fix: true, strict: false }],
    [['--fix', '--yes'], { fix: true, yes: true, strict: false }],
    [['--fix', '--format=text'], { fix: true, json: false }],
  ];

  for (const [args, options] of ACCEPTED) {
    it(`[CF-01] the arguments ${JSON.stringify(args)} are accepted`, () => {
      const parsed = parseCheckArgs(args);

      expect(parsed).toMatchObject({ kind: 'ok', value: options });
      expect(parsed).not.toHaveProperty('value.agent');
      if (args.includes('--yes')) expect(parsed).toHaveProperty('value.yes', true);
      else expect(parsed).not.toHaveProperty('value.yes');
    });
  }

  const USAGE_ERRORS: readonly (readonly [readonly string[], string])[] = [
    [['--yes'], '--yes needs --fix'],
    [['--fix', '--format=json'], '--fix cannot be combined with --format=json'],
    [['--fix', '--format=agent'], '--fix cannot be combined with --format=agent'],
    [['--fix', '--json'], '--json is now --format=json'],
    [
      ['--fix', '--yes', '--strict'],
      'Unknown option: --strict. Usage: better-effect check [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]',
    ],
  ];

  for (const [args, message] of USAGE_ERRORS) {
    it(`[CF-01] the arguments ${JSON.stringify(args)} are a usage error`, () => {
      const parsed = parseCheckArgs(args);

      expect(parsed).toMatchObject({ kind: 'failure' });
      expect(parsed).toHaveProperty('error', expect.stringContaining(message));
    });
  }

  it(
    '[CF-02] check alone only reports, and --fix without a terminal applies the lint fixes',
    async () => {
      const dir = await durationProject();

      const before = await run(dir, []);

      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      expect(before.lines.join('\n')).toContain(`src/a.ts:3: ${DURATION_RULE}`);

      const fixed = await run(dir, ['--fix']);

      await expect(source(dir)).resolves.toBe(FIXED);
      const after = await run(dir, []);
      expect(fixed.lines).toStrictEqual(['fixed: src/a.ts (lint)', ...after.lines]);
      expect(after.lines.join('\n')).not.toContain(DURATION_RULE);
      expect(fixed.exitCode).toBe(after.exitCode);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-03] a generator runs after the lint fixes, and --yes asks nothing',
    async () => {
      const dir = await durationProject();
      const { questions, hooks } = asking('n');

      const outcome = await run(dir, ['--fix', '--yes'], { ...hooks, generators: [stamp] });

      await expect(source(dir)).resolves.toBe(`${FIXED}// stamped\n`);
      expect(outcome.lines[0]).toBe('fixed: src/a.ts (lint, stamp)');
      expect(questions).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const ANSWERS: readonly (readonly [string, string, string])[] = [
    ['y', FIXED, 'fixed: src/a.ts (lint)'],
    ['Y', FIXED, 'fixed: src/a.ts (lint)'],
    ['yes', FIXED, 'fixed: src/a.ts (lint)'],
    ['n', DURATION_SOURCE, 'check --fix: no files changed'],
    ['', DURATION_SOURCE, 'check --fix: no files changed'],
    ['nope', DURATION_SOURCE, 'check --fix: no files changed'],
  ];
  for (const [answer, text, first] of ANSWERS) {
    it(
      `[CF-04] on a terminal the answer ${JSON.stringify(answer)} decides`,
      async () => {
        const dir = await durationProject();
        const { questions, hooks } = asking(answer);

        const outcome = await run(dir, ['--fix'], hooks);

        expect(questions).toHaveLength(1);
        expect(questions[0]).toContain('src/a.ts (lint)');
        expect(questions[0]?.endsWith('Apply mechanical fixes to 1 files? [y/N] ')).toBe(true);
        await expect(source(dir)).resolves.toBe(text);
        expect(outcome.lines[0]).toBe(first);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[CF-05] a project with nothing to fix is not written',
    async () => {
      const dir = await makeProject({ 'package.json': PACKAGE, 'src/a.ts': FIXED });
      const files = ['package.json', 'tsconfig.json', 'src/a.ts'];
      const state = async (): Promise<readonly (readonly [string, number])[]> =>
        Promise.all(
          files.map(async (file) => [
            await readFileText(dir, file),
            (await stat(join(dir, file))).mtimeMs,
          ]),
        );
      const before = await state();
      const readOnly = await run(dir, []);

      const outcome = await run(dir, ['--fix'], { generators: [silent] });

      await expect(state()).resolves.toStrictEqual(before);
      expect(outcome.lines).toStrictEqual(['check --fix: no mechanical fixes', ...readOnly.lines]);
      expect(outcome.exitCode).toBe(readOnly.exitCode);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-05] a second run after a fix finds nothing to fix',
    async () => {
      const dir = await durationProject();
      await run(dir, ['--fix', '--yes']);

      const second = await run(dir, ['--fix', '--yes']);

      expect(second.lines[0]).toBe('check --fix: no mechanical fixes');
      await expect(source(dir)).resolves.toBe(FIXED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-06] a generator that throws stops the run before any write',
    async () => {
      const dir = await durationProject();
      const boom = generator('stamp', async () => Promise.reject(new Error('boom')));

      const outcome = await run(dir, ['--fix', '--yes'], { generators: [boom] });

      expect(outcome).toStrictEqual({
        exitCode: 7,
        lines: [`${INTERNAL}fix generator stamp failed: boom`],
      });
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-07] an edit lexically outside the project is refused before any write',
    async () => {
      const root = await makeProject({
        'outside.ts': B_SOURCE,
        'app/tsconfig.json': FIXTURE_TSCONFIG,
        'app/package.json': PACKAGE,
        'app/src/a.ts': DURATION_SOURCE,
      });
      const escape = rewriting('escape', '../outside.ts', (text) => `${text}// escaped\n`);

      const outcome = await run(join(root, 'app'), ['--fix', '--yes'], { generators: [escape] });

      expect(outcome).toStrictEqual({
        exitCode: 7,
        lines: [`${INTERNAL}fix escape targets ../outside.ts, which is outside the project`],
      });
      await expect(readFileText(root, 'outside.ts')).resolves.toBe(B_SOURCE);
      await expect(source(join(root, 'app'))).resolves.toBe(DURATION_SOURCE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-07] an edit through a link that leaves the project is refused before any write',
    async () => {
      const dir = await durationProject();
      const elsewhere = await mkdtemp(join(tmpdir(), 'be-cli-outside-'));
      folders.push(elsewhere);
      const outside = join(elsewhere, 'outside.ts');
      await writeFile(outside, B_SOURCE);
      await symlink(outside, join(dir, 'src', 'link.ts'));
      const escape = rewriting('escape', 'src/link.ts', (text) => `${text}// escaped\n`);

      const outcome = await run(dir, ['--fix', '--yes'], { generators: [escape] });

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines).toHaveLength(1);
      expect(
        outcome.lines[0]?.startsWith(
          `${INTERNAL}fix escape targets src/link.ts, which resolves outside the project to `,
        ),
      ).toBe(true);
      expect(outcome.lines[0]?.endsWith(await realpath(outside))).toBe(true);
      await expect(readFileText(elsewhere, 'outside.ts')).resolves.toBe(B_SOURCE);
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CF-07] a port without realpath cannot run --fix', async () => {
    const dir = await durationProject();
    const ports: Ports = { ...quiet, fs: { ...nodeFs, realpath: undefined } };

    const outcome = await run(dir, ['--fix', '--yes'], { generators: [silent] }, ports);

    expect(outcome).toStrictEqual({
      exitCode: 7,
      lines: [`${INTERNAL}check --fix needs a file system port with realpath and createText`],
    });
    await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
  });

  it(
    '[CF-08] a failed write names the file and leaves it and a foreign temporary file alone',
    async () => {
      const dir = await durationProject({ 'src/a.ts.be-tmp': 'unrelated\n' });
      const failing = failingWritePorts((path) => path.endsWith('src/a.ts'));

      const outcome = await run(dir, ['--fix', '--yes'], {}, { ...failing, exec: quietExec });

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines.join('\n')).toContain('src/a.ts');
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      await expect(readFileText(dir, 'src/a.ts.be-tmp')).resolves.toBe('unrelated\n');
      await expect(listDir(dir, 'src')).resolves.toStrictEqual(['a.ts', 'a.ts.be-tmp']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-08] a successful write leaves a foreign temporary file alone',
    async () => {
      const dir = await durationProject({ 'src/a.ts.be-tmp': 'unrelated\n' });

      await run(dir, ['--fix', '--yes']);

      await expect(source(dir)).resolves.toBe(FIXED);
      await expect(readFileText(dir, 'src/a.ts.be-tmp')).resolves.toBe('unrelated\n');
      await expect(listDir(dir, 'src')).resolves.toStrictEqual(['a.ts', 'a.ts.be-tmp']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-09] a change made while the question waits is never overwritten',
    async () => {
      const dir = await durationProject();
      const { hooks } = asking('y', async () => appendFile(join(dir, 'src', 'a.ts'), USER_EDIT));

      const outcome = await run(dir, ['--fix'], hooks);

      await expect(source(dir)).resolves.toBe(`${DURATION_SOURCE}${USER_EDIT}`);
      const readOnly = await run(dir, []);
      expect(outcome.lines).toStrictEqual([changedLine('src/a.ts'), ...readOnly.lines]);
      expect(readOnly.lines.join('\n')).toContain(DURATION_RULE);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const LATE_WRITES: readonly (readonly [string, (dir: string) => FixGenerator, string, string])[] =
    [
      [
        'src/b.ts',
        (dir: string): FixGenerator =>
          generator('late', async ({ read }) => {
            await read('src/b.ts');
            await writeFile(join(dir, 'src', 'b.ts'), 'export const b = 2;\n');
            return [{ file: 'src/b.ts', text: `${B_SOURCE}// late\n` }];
          }),
        DURATION_SOURCE,
        'export const b = 2;\n',
      ],
      [
        'src/a.ts',
        (dir: string): FixGenerator =>
          generator('toucher', async () => {
            await appendFile(join(dir, 'src', 'a.ts'), USER_EDIT);
            return [];
          }),
        `${DURATION_SOURCE}${USER_EDIT}`,
        B_SOURCE,
      ],
    ];
  for (const [file, make, a, b] of LATE_WRITES) {
    it(
      `[CF-10] a change after a producer read ${file} stops every write`,
      async () => {
        const dir = await durationProject({ 'src/b.ts': B_SOURCE });

        const outcome = await run(dir, ['--fix', '--yes'], { generators: [make(dir)] });

        await expect(source(dir)).resolves.toBe(a);
        await expect(readFileText(dir, 'src/b.ts')).resolves.toBe(b);
        const readOnly = await run(dir, []);
        expect(outcome.lines).toStrictEqual([changedLine(file), ...readOnly.lines]);
        expect(outcome.exitCode).toBe(1);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[CF-11] an edit of a file the generator did not read is refused',
    async () => {
      const dir = await durationProject();
      const blind = generator('blind', async () =>
        Promise.resolve([{ file: 'src/a.ts', text: FIXED }]),
      );

      const outcome = await run(dir, ['--fix', '--yes'], { generators: [blind] });

      expect(outcome).toStrictEqual({
        exitCode: 7,
        lines: [`${INTERNAL}fix blind edits src/a.ts without reading it through context.read`],
      });
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-12] edits of one real file through two paths are refused',
    async () => {
      const dir = await durationProject({ 'src/b.ts': B_SOURCE });
      await symlink('b.ts', join(dir, 'src', 'alias.ts'));
      const twin = generator('twin', async ({ read }) => {
        await read('src/b.ts');
        await read('src/alias.ts');
        return [
          { file: 'src/b.ts', text: 'export const b = 2;\n' },
          { file: 'src/alias.ts', text: 'export const b = 3;\n' },
        ];
      });

      const outcome = await run(dir, ['--fix', '--yes'], { generators: [twin] });

      const real = await realpath(join(dir, 'src', 'b.ts'));
      expect(outcome).toStrictEqual({
        exitCode: 7,
        lines: [
          `${INTERNAL}fixes for src/alias.ts and src/b.ts resolve to the same file ${real}; edit it through one path only`,
        ],
      });
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      await expect(readFileText(dir, 'src/b.ts')).resolves.toBe(B_SOURCE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-1210-1] [regression] overlapping reads of one file through two paths share one base',
    async () => {
      const dir = await durationProject({ 'src/b.ts': B_SOURCE });
      const target = join(dir, 'src', 'b.ts');
      const edited = `${B_SOURCE}${USER_EDIT}`;
      let generating = false;
      let diskReads = 0;
      const ports: Ports = {
        ...quiet,
        fs: {
          ...nodeFs,
          readText: async (path) => {
            const text = await nodeFs.readText(path);
            if (generating && path === target) {
              diskReads += 1;
              await writeFile(target, edited);
            }
            return text;
          },
        },
      };
      const texts: (string | undefined)[] = [];
      const twice = generator('twice', async ({ read }) => {
        generating = true;
        texts.push(...(await Promise.all([read('src/b.ts'), read('./src/b.ts')])));
        generating = false;
        return [{ file: './src/b.ts', text: `${B_SOURCE}// twice\n` }];
      });

      const outcome = await run(dir, ['--fix', '--yes'], { generators: [twice] }, ports);

      expect(diskReads).toBe(1);
      expect(texts).toStrictEqual([B_SOURCE, B_SOURCE]);
      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      await expect(readFileText(dir, 'src/b.ts')).resolves.toBe(edited);
      const readOnly = await run(dir, []);
      expect(outcome.lines).toStrictEqual([changedLine('src/b.ts'), ...readOnly.lines]);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-1210-2] [regression] a folder removed while the question waits is reported as changed',
    async () => {
      const dir = await durationProject({ [PENDING]: B_SOURCE });

      const outcome = await runWhileFolderGoes(dir);

      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      await expect(listDir(dir, 'src')).resolves.toStrictEqual(['a.ts']);
      const readOnly = await run(dir, []);
      expect(outcome.lines).toStrictEqual([changedLine(PENDING), ...readOnly.lines]);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-1210-3] [regression] a folder replaced by a file while the question waits is reported as changed',
    async () => {
      const dir = await durationProject({ [PENDING]: B_SOURCE });

      const outcome = await runWhileFolderGoes(dir, async (folder) => writeFile(folder, USER_EDIT));

      await expect(source(dir)).resolves.toBe(DURATION_SOURCE);
      await expect(listDir(dir, 'src')).resolves.toStrictEqual(['a.ts', 'deep']);
      await expect(readFileText(dir, 'src/deep')).resolves.toBe(USER_EDIT);
      const readOnly = await run(dir, []);
      expect(outcome.lines).toStrictEqual([changedLine(PENDING), ...readOnly.lines]);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
