import { execFileSync } from 'node:child_process';
import { chmod, mkdir, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeExec } from '../src/node-host.ts';
import type { PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  FIXED_SOURCE,
  LATE_SOURCE,
  OTHER_SOURCE,
  batchSubject,
  checkAfter,
  committedFiles,
  drive,
  expectNoCheckout,
  head,
  interceptingPorts,
  isCheckout,
  lateName,
  noProgressLine,
  status,
  subjects,
} from './support/fix-agent-fixtures.ts';
import type { Driven, Setup } from './support/fix-agent-fixtures.ts';
import {
  FIXTURE_TSCONFIG,
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const compilingPorts: Ports = {
  ...realPorts,
  exec: {
    run: async (command, args, cwd, options) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? { code: 127, stdout: '', stderr: '' }
        : nodeExec.run(command, args, cwd, options),
  },
};

const compiled = (): Ports => compilingPorts;

const LATE_FILE = lateName(1);
const OTHER_FILE = 'src/other.ts';
const PACKAGE_FILE = 'src/pkg/other.ts';
const IGNORE = 'node_modules/\nbe-check.jsonl\n';

const libTsconfig = (outDir: string): string =>
  JSON.stringify({
    compilerOptions: {
      composite: true,
      strict: true,
      target: 'es2023',
      types: [],
      rootDir: 'src',
      outDir,
    },
    include: ['src'],
  });

const ROOT_WITH_LIB = JSON.stringify({
  ...JSON.parse(FIXTURE_TSCONFIG),
  references: [{ path: './lib' }],
});

const libFiles = (outDir: string): Record<string, string> => ({
  '.gitignore': `${IGNORE}lib/${outDir}/\n`,
  'tsconfig.json': ROOT_WITH_LIB,
  'lib/tsconfig.json': libTsconfig(outDir),
  'lib/src/index.ts': 'export const built = 1;\n',
  [`lib/${outDir}/index.d.ts`]: 'export declare const built: number;\n',
  [LATE_FILE]: LATE_SOURCE,
});

const BUILT_OUTPUT: Readonly<Record<string, string>> = {
  ...libFiles('dist'),
  [OTHER_FILE]:
    "import { built } from '../lib/dist/index.js';\nexport const other: number = built;\n",
};

const NESTED_MODULES: Readonly<Record<string, string>> = {
  [LATE_FILE]: LATE_SOURCE,
  'src/pkg/node_modules/dep/index.d.ts': 'export declare const dep: number;\n',
  [PACKAGE_FILE]: "import { dep } from 'dep';\nexport const used: number = dep;\n",
};

const TYPE_ERRORS = [
  "export const a: number = 'a';",
  "export const b: number = 'b';",
  "export const c: number = 'c';",
  '',
].join('\n');

const writing =
  (files: Readonly<Record<string, string>>) =>
  async (request: PolishRequest): Promise<void> =>
    writeTree(request.repo, files);

function expectKept(run: Driven): void {
  expect(run.outcome.exitCode, run.text).toBe(0);
  expect(run.requests).toHaveLength(1);
  expect(status(run.dir)).toBe('');
  expect(subjects(run.dir)).toStrictEqual(['base', batchSubject(1, 2, 0)]);
}

function expectDropped(run: Driven, line: string): void {
  expect(
    run.outcome.lines.filter((entry) => entry.includes('no progress')),
    run.text,
  ).toStrictEqual([line]);
  expect(run.outcome.exitCode).toBe(1);
  expect(head(run.dir)).toBe(run.base);
  expect(status(run.dir)).toBe('');
}

const readers = (from: string): Record<string, string> =>
  Object.fromEntries(
    ['r1', 'r2', 'r3'].map((name) => [
      `src/${name}.ts`,
      `import { built } from '${from}';\nexport const ${name}: number = built;\n`,
    ]),
  );

const referenced = (outDir: string): Record<string, string> => ({
  ...libFiles(outDir),
  ...readers(`../lib/${outDir}/index.js`),
});

const GENERATED = {
  '.gitignore': `${IGNORE}src/generated.ts\n`,
  'src/generated.ts': 'export const built: number = 1;\n',
  [LATE_FILE]: LATE_SOURCE,
  ...readers('./generated.js'),
};

const WORKSPACE = {
  'src/bar/package.json': JSON.stringify({ name: '@fix/bar', types: './index.ts' }),
  'src/bar/index.ts': "export const dep: string = 'a';\n",
  'src/foo/other.ts': "import { dep } from '@fix/bar';\nexport const used: number = dep;\n",
};

const DEP_TYPES = 'export declare const dep: number;\n';
const USED = "import { dep } from 'dep';\nexport const used: number = dep;\n";
const MISUSED = USED.replace('used: number', 'used: string');
const LINKED_DEP = {
  '.gitignore': 'node_modules\nbe-check.jsonl\n',
  [OTHER_FILE]: MISUSED,
};
const NESTED_DEP = {
  'src/pkg/node_modules/dep/index.d.ts': DEP_TYPES,
  [PACKAGE_FILE]: MISUSED,
};
const UNUSED_DEP = { ...NESTED_DEP, [PACKAGE_FILE]: "export const used: number = 'a';\n" };

const LATE_FIX = writing({ [LATE_FILE]: FIXED_SOURCE });
const DEP_FIX = writing({ [OTHER_FILE]: USED });
const PACKAGE_FIX = writing({ [PACKAGE_FILE]: USED });

const inFolder = (folder: string): Record<string, string> => ({
  '.gitignore': `${IGNORE}${folder}/\n`,
  [LATE_FILE]: LATE_SOURCE,
});

const outside = async (): Promise<string> =>
  makeProject({
    'dep/package.json': JSON.stringify({ name: 'dep', types: './index.d.ts' }),
    'dep/index.d.ts': DEP_TYPES,
  });

async function linkAt(dir: string, path: string, target: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await symlink(target, join(dir, path));
}

async function addOddFiles(dir: string): Promise<void> {
  await writeTree(dir, { 'data/secret': 'x' });
  await chmod(join(dir, 'data/secret'), 0);
  execFileSync('mkfifo', [join(dir, 'data/pipe')]);
}

const listing = (result: ExecResult) => (): Ports =>
  interceptingPorts(async ({ command, args }) =>
    Promise.resolve(
      command === 'git' && args[0] === 'ls-files' && args.includes('--ignored')
        ? result
        : undefined,
    ),
  );

const uncheckedLine = (reason: string): string =>
  `check --fix: batch 1 stopped: the candidate could not be checked: ${reason}`;

function expectOneCommit(run: Driven, before: number, file: string): void {
  expect([run.outcome.exitCode, subjects(run.dir), status(run.dir)], run.text).toStrictEqual([
    0,
    ['base', batchSubject(1, before, 0)],
    '',
  ]);
  expect(run.requests).toHaveLength(1);
  expect(committedFiles(run.dir)).toStrictEqual([file]);
  expectNoCheckout(run.dir, run.requests);
}

const CASES: readonly (readonly [string, Setup, number, string])[] = [
  ['[AG-293-10] ignored lib/dist', { files: referenced('dist'), act: LATE_FIX }, 2, LATE_FILE],
  ['[AG-293-4] ignored lib/build', { files: referenced('build'), act: LATE_FIX }, 2, LATE_FILE],
  ['[AG-293-5] one ignored generated file', { files: GENERATED, act: LATE_FIX }, 2, LATE_FILE],
  [
    '[AG-293-6] a nested workspace link',
    {
      files: WORKSPACE,
      prepare: async (dir) => linkAt(dir, 'src/foo/node_modules/@fix/bar', '../../../bar'),
      act: writing({ 'src/bar/index.ts': 'export const dep: number = 1;\n' }),
    },
    1,
    'src/bar/index.ts',
  ],
  [
    '[AG-293-7] a new import of a nested dependency',
    { files: UNUSED_DEP, act: PACKAGE_FIX },
    1,
    PACKAGE_FILE,
  ],
  [
    '[AG-293-9] [regression] an unrelated link to a folder outside',
    { prepare: async (dir) => linkAt(dir, 'node_modules/outside', await outside()) },
    2,
    LATE_FILE,
  ],
  [
    '[AG-293-11] [regression] a dependency that is linked from outside',
    {
      files: LINKED_DEP,
      act: DEP_FIX,
      prepare: async (dir) => linkAt(dir, 'node_modules/dep', join(await outside(), 'dep')),
    },
    1,
    OTHER_FILE,
  ],
  [
    '[AG-293-12] [regression] a node_modules that is itself a link to a folder outside',
    {
      files: LINKED_DEP,
      act: DEP_FIX,
      prepare: async (dir) => linkAt(dir, 'node_modules', await outside()),
    },
    1,
    OTHER_FILE,
  ],
  [
    '[AG-293-13] [regression] a link to a program outside',
    {
      files: inFolder('.venv'),
      prepare: async (dir) => linkAt(dir, '.venv/bin/python', process.execPath),
    },
    2,
    LATE_FILE,
  ],
  [
    '[AG-293-14] [regression] a broken link and a link loop',
    {
      prepare: async (dir) => {
        await linkAt(dir, 'node_modules/.bin/gone', '../gone/cli.js');
        await linkAt(dir, 'node_modules/.bin/loop', 'loop');
      },
    },
    2,
    LATE_FILE,
  ],
  [
    '[AG-293-15] [regression] a pipe and a file that cannot be read',
    { files: inFolder('data'), prepare: addOddFiles },
    2,
    LATE_FILE,
  ],
];

afterAll(cleanupProjects);

describe('check --fix --agent measures a batch against its own checkout', () => {
  for (const [title, setup, before, file] of CASES) {
    it(
      title,
      async () => {
        const run = await drive({ ports: compiled, ...setup });

        expectOneCommit(run, before, file);
        if (setup.files === LINKED_DEP) {
          expect(await readFileText(run.dir, 'node_modules/dep/index.d.ts')).toBe(DEP_TYPES);
        }
      },
      AGENT_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[AG-293-16] [regression] an ignored entry that is gone after the listing',
    async () => {
      const run = await drive({ ports: listing({ code: 0, stdout: 'gone/cache\0', stderr: '' }) });

      expectOneCommit(run, 1, LATE_FILE);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-293-8] a failed ignored listing stops publication',
    async () => {
      const run = await drive({
        ports: listing({ code: 1, stdout: '', stderr: 'fatal: cannot list inputs' }),
      });

      expect(run.outcome.lines).toContain(uncheckedLine('fatal: cannot list inputs'));
      expect([head(run.dir), status(run.dir)]).toStrictEqual([run.base, '']);
      expectNoCheckout(run.dir, run.requests);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-293-17] an unsafe or incomplete list of ignored files stops publication',
    async () => {
      for (const [stdout, reason] of [
        ['../x\0', 'cannot safely copy ignored input ../x'],
        ['.git/config\0', 'cannot safely copy ignored input .git/config'],
        [
          'node_modules/outside/index.d.ts\0',
          'cannot safely copy ignored input node_modules/outside/index.d.ts',
        ],
        ['src', 'incomplete ignored file list'],
      ] as const) {
        const run = await drive({
          prepare: async (dir) => linkAt(dir, 'node_modules/outside', join(await outside(), 'dep')),
          ports: listing({ code: 0, stdout, stderr: '' }),
        });

        expect(run.outcome.lines).toContain(uncheckedLine(reason));
        expect([head(run.dir), status(run.dir)]).toStrictEqual([run.base, '']);
        expectNoCheckout(run.dir, run.requests);
      }
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-293-1] a module that the checkout misses does not mask a live fix',
    async () => {
      const run = await drive({ files: NESTED_DEP, act: PACKAGE_FIX, ports: compiled });

      expectOneCommit(run, 1, PACKAGE_FILE);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  for (const [id, action] of [
    [2, 'reject'],
    [3, 'edit'],
  ] as const) {
    it(
      `[AG-293-${String(id)}] the check of the candidate stops safely on ${action}`,
      async () => {
        const run = await drive({
          files: NESTED_DEP,
          act: PACKAGE_FIX,
          ports: compiled,
          hooks: (dir, requests) => ({
            check: checkAfter(async (cwd) => {
              if (!isCheckout(cwd) || requests.length === 0 || requests[0]?.repo === cwd) return;
              if (action === 'reject') return panic(new Error('candidate check broke'));
              await writeTree(dir, { 'user.txt': 'keep\n' });
            }),
          }),
        });

        if (action === 'reject') {
          expect(run.outcome).toStrictEqual({
            exitCode: 7,
            lines: ['better-effect check: internal error: candidate check broke'],
          });
          expect(status(run.dir)).toBe('');
        } else {
          expect(run.outcome.lines).toContain(
            'check --fix: the working tree changed while batch 1 was checked; the batch was not applied',
          );
          expect(status(run.dir)).toBe('?? user.txt\n');
        }
        expect(head(run.dir)).toBe(run.base);
        expectNoCheckout(run.dir, run.requests);
      },
      AGENT_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[AG-41] ignored build output of a referenced project does not stop a good batch',
    async () => {
      const run = await drive({ files: BUILT_OUTPUT, act: LATE_FIX, ports: compiled });

      expectKept(run);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-42] a nested node_modules does not stop a good batch',
    async () => {
      const run = await drive({ files: NESTED_MODULES, act: LATE_FIX, ports: compiled });

      expectKept(run);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-43] a batch that adds type errors is dropped',
    async () => {
      const run = await drive({
        files: { [LATE_FILE]: LATE_SOURCE, [OTHER_FILE]: OTHER_SOURCE },
        act: writing({ [LATE_FILE]: FIXED_SOURCE, [OTHER_FILE]: TYPE_ERRORS }),
        ports: compiled,
      });

      expectDropped(run, noProgressLine(1, [2, 3], [LATE_FILE, OTHER_FILE]));
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-44] a batch that removes only an error of the checkout is rolled back',
    async () => {
      const run = await drive({
        files: BUILT_OUTPUT,
        act: writing({ [OTHER_FILE]: OTHER_SOURCE }),
        ports: compiled,
      });

      expectDropped(run, noProgressLine(1, [2, 2], [OTHER_FILE]));
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-46] [regression] the report that a check writes in the checkout is not committed',
    async () => {
      const run = await drive({
        files: {
          '.gitignore': 'node_modules/\n',
          'be-check.jsonl': '',
          [LATE_FILE]: LATE_SOURCE,
        },
        hooks: () => ({
          check: checkAfter(async (cwd) => {
            if (isCheckout(cwd)) await writeTree(cwd, { 'be-check.jsonl': 'from the checkout\n' });
          }),
        }),
      });

      expect(committedFiles(run.dir)).toStrictEqual([LATE_FILE]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );
});
