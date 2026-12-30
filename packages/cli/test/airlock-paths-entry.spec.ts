import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { generateModules } from '../src/generate.ts';
import { pathsEntry } from '../src/init/paths-entry.ts';
import { readAirlockPlacement } from '../src/init/placement.ts';
import { runInit } from '../src/init/stage.ts';
import type { Ports } from '../src/ports.ts';
import { fixUnknownFailure } from '../src/repair-fixes.ts';
import type { ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { locate } from './support/repair-fixtures.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const project: ProjectInfo = {
  cwd: '/p',
  tsconfig: 'tsconfig.json',
  packageJSON: { name: '@acme/root' },
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const APP_MAIN = 'apps/api/src/main.ts';
const START_IMPORT = "import { UnknownFailure } from '../../../airlocks/unknown.ts';";
const PATH_IMPORT = "import { UnknownFailure } from '../../../libs/airlocks/src/unknown.ts';";
const NAMED_IMPORT = "import { UnknownFailure } from '@acme/airlocks/unknown';";

const BASE_FILE = 'tsconfig.base.json';
const ROOT_FILE = 'tsconfig.json';
const BASE_PATH = `/p/${BASE_FILE}`;
const ROOT_PATH = `/p/${ROOT_FILE}`;
const LIBRARY_PATH = '/p/libs/airlocks/package.json';

const TARGET = { name: '@acme/airlocks', moduleFolder: 'libs/airlocks/src' } as const;
const KEY = '@acme/airlocks/*';
const VALUE = './libs/airlocks/src/*.ts';
const ENTRY = `"${KEY}": ["${VALUE}"]`;
const PATHS = `"paths": { ${ENTRY} }`;
const EMPTY_AFTER = `{ "compilerOptions": { ${PATHS} } }`;
const STRICT_BEFORE = '{ "compilerOptions": { "strict": true } }';
const STRICT_AFTER = `{ "compilerOptions": { "strict": true, ${PATHS} } }`;
const EXTENDS_BASE = './tsconfig.base.json';

const NX_WORLD = {
  '/p/package.json': '{"name":"@acme/root"}',
  '/p/nx.json': '{}',
  [`/p/${APP_MAIN}`]: START_IMPORT,
};

const config = (compilerOptions: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ compilerOptions });

function nxWorld(files: Readonly<Record<string, string>>): FakeWorld {
  return fakeWorld({ files: { ...NX_WORLD, ...files } });
}

async function generateLibrary(
  ports: Ports,
  target: ProjectInfo = project,
): Promise<readonly string[]> {
  const generated = await generateModules(target, [APP_MAIN], ports);
  return valueOfOp(ensureAirlockLibrary(target, generated, [APP_MAIN], ports));
}

const mainOf = (world: FakeWorld): string | undefined => world.files.get(`/p/${APP_MAIN}`);

const configWrites = (world: FakeWorld): readonly string[] =>
  world.writes.filter((path) => path.startsWith('/p/tsconfig'));

const airlockLines = async (
  files: Readonly<Record<string, string>>,
): Promise<readonly string[]> => {
  const world = nxWorld(files);
  const style = { importStyle: 'packages', extension: '.ts' } as const;
  const result = await valueOfOp(runInit('/p', world.ports, style));
  return result.lines.filter((line) => line.includes('airlocks'));
};

describe('airlock library paths entry', () => {
  it('[PTE-01] an Nx repository without workspaces gets one entry and imports by name', async () => {
    const world = nxWorld({ [BASE_PATH]: STRICT_BEFORE });
    const generated = await generateModules(project, [APP_MAIN], world.ports);
    expect(generated).toStrictEqual([
      { module: 'airlocks/unknown.ts', path: 'libs/airlocks/src/unknown.ts', status: 'written' },
    ]);
    await expect(
      valueOfOp(ensureAirlockLibrary(project, generated, [APP_MAIN], world.ports)),
    ).resolves.toStrictEqual(['libs/airlocks/package.json', BASE_FILE]);
    expect(world.files.get(BASE_PATH)).toBe(STRICT_AFTER);
    expect(mainOf(world)).toBe(NAMED_IMPORT);
    expect(world.files.has('/p/libs/airlocks/src/unknown.ts')).toBe(true);
  });

  it('[PTE-02] the entry is a text insert that keeps comments, line ends, commas and the byte order mark (R9)', () => {
    for (const [before, after] of [
      ['{}', EMPTY_AFTER],
      ['\uFEFF{}', `\uFEFF${EMPTY_AFTER}`],
      [
        '{\n  "compilerOptions": {\n    "strict": true // keep\n  }\n}\n',
        `{\n  "compilerOptions": {\n    "strict": true, // keep\n    ${PATHS}\n  }\n}\n`,
      ],
      [
        '{\r\n  "compilerOptions": {\r\n    "paths": {\r\n      "@acme/ui": ["./libs/ui/src/index.ts"],\r\n    },\r\n  },\r\n}\r\n',
        `{\r\n  "compilerOptions": {\r\n    "paths": {\r\n      "@acme/ui": ["./libs/ui/src/index.ts"],\r\n      ${ENTRY},\r\n    },\r\n  },\r\n}\r\n`,
      ],
      [
        '{\n  "compilerOptions": {\n    "paths": {} /* aliases */\n  }\n}\n',
        `{\n  "compilerOptions": {\n    "paths": { ${ENTRY} } /* aliases */\n  }\n}\n`,
      ],
      [
        '{ "compilerOptions": { "paths": { /* none */ } } }',
        `{ "compilerOptions": { "paths": { ${ENTRY} /* none */ } } }`,
      ],
      [
        '{\n  "compilerOptions": {\n    "paths": { "a/*": ["./a/*"], "b/*": ["./b/*"] } // libs\n  }\n}\n',
        `{\n  "compilerOptions": {\n    "paths": { "a/*": ["./a/*"], "b/*": ["./b/*"], ${ENTRY} } // libs\n  }\n}\n`,
      ],
    ] as const) {
      expect(pathsEntry(BASE_FILE, before, TARGET), before).toStrictEqual({
        kind: 'added',
        text: after,
      });
      expect(pathsEntry(BASE_FILE, after, TARGET), after).toStrictEqual({ kind: 'present' });
    }
  });

  it('[PTE-03] a second run writes nothing and changes no file', async () => {
    const world = nxWorld({ [BASE_PATH]: STRICT_BEFORE });
    await generateLibrary(world.ports);
    expect(world.files.get(BASE_PATH)).toBe(STRICT_AFTER);
    const files = new Map(world.files);
    const writes = [...world.writes];
    await expect(generateLibrary(world.ports)).resolves.toStrictEqual([]);
    expect(world.writes).toStrictEqual(writes);
    expect(world.files).toStrictEqual(files);
  });

  it('[PTE-04] an existing entry stays, and names the library only when its first path ends in the module files (R7, R8)', async () => {
    for (const [paths, expected] of [
      [{ [KEY]: ['libs/airlocks/src/*.ts'] }, NAMED_IMPORT],
      [{ [KEY]: [VALUE, './other/*.ts'] }, NAMED_IMPORT],
      [{ [KEY]: ['libs/airlocks/src/*'] }, PATH_IMPORT],
      [{ [KEY]: ['./other/*.ts', VALUE] }, PATH_IMPORT],
      [{ [KEY]: ['/libs/airlocks/src/*.ts'] }, PATH_IMPORT],
      [{ [KEY]: [] }, PATH_IMPORT],
      [{ [KEY]: null }, PATH_IMPORT],
      [{ '@acme/airlocks/unknown': ['./libs/airlocks/src/unknown.ts'] }, PATH_IMPORT],
    ] as const) {
      const before = config({ baseUrl: '.', paths });
      const world = nxWorld({ [BASE_PATH]: before });
      await generateLibrary(world.ports);
      expect(mainOf(world), before).toBe(expected);
      expect(world.files.get(BASE_PATH), before).toBe(before);
    }
  });

  it('[PTE-05] [regression] with no config or one that cannot take the entry, files import by path', async () => {
    for (const text of [
      undefined,
      '',
      '{',
      '[]',
      '{"compilerOptions":null}',
      '{"compilerOptions":{"paths":[]}}',
      '{"compilerOptions":{},"compilerOptions":{}}',
    ]) {
      const world = nxWorld(text === undefined ? {} : { [BASE_PATH]: text });
      await generateLibrary(world.ports);
      expect(mainOf(world), text).toBe(PATH_IMPORT);
      expect(world.files.get(BASE_PATH), text).toBe(text);
    }
  });

  it('[PTE-06] [regression] workspace patterns, a single app and Turborepo leave the config alone (R1)', async () => {
    const singleApp: ProjectInfo = {
      ...project,
      packageJSON: { name: '@acme/root', 'better-effect': { init: { layout: 'single-app' } } },
    };
    for (const { name, files, target, expected } of [
      {
        name: 'libs pattern',
        files: { '/p/nx.json': '{}', '/p/pnpm-workspace.yaml': "packages: ['libs/*']\n" },
        target: project,
        expected: NAMED_IMPORT,
      },
      {
        name: 'apps pattern',
        files: { '/p/nx.json': '{}', '/p/pnpm-workspace.yaml': "packages: ['apps/*']\n" },
        target: project,
        expected: PATH_IMPORT,
      },
      {
        name: 'single-app override',
        files: { '/p/nx.json': '{}' },
        target: singleApp,
        expected: START_IMPORT,
      },
      {
        name: 'broken pattern file',
        files: { '/p/nx.json': '{}', '/p/pnpm-workspace.yaml': 'packages: nope\n' },
        target: project,
        expected: PATH_IMPORT,
      },
      {
        name: 'Turborepo',
        files: { '/p/turbo.json': '{}' },
        target: project,
        expected: PATH_IMPORT,
      },
    ]) {
      const world = fakeWorld({
        files: {
          '/p/package.json': JSON.stringify(target.packageJSON),
          [`/p/${APP_MAIN}`]: START_IMPORT,
          [BASE_PATH]: '{}',
          ...files,
        },
      });
      await generateLibrary(world.ports, target);
      expect(mainOf(world), name).toBe(expected);
      expect(world.files.get(BASE_PATH), name).toBe('{}');
    }
  });

  it('[PTE-07] the path starts at baseUrl, and a config that hides where paths start is refused with its reason (R4, R5, R6)', () => {
    for (const [root, path] of [
      ['.', VALUE],
      ['./libs/', './airlocks/src/*.ts'],
      ['apps/web', '../../libs/airlocks/src/*.ts'],
    ] as const) {
      const before = `{ "compilerOptions": { "baseUrl": "${root}" } }`;
      const after = `{ "compilerOptions": { "baseUrl": "${root}", "paths": { "${KEY}": ["${path}"] } } }`;
      expect(pathsEntry(BASE_FILE, before, TARGET), root).toStrictEqual({
        kind: 'added',
        text: after,
      });
      expect(pathsEntry(BASE_FILE, after, TARGET), root).toStrictEqual({ kind: 'present' });
    }
    expect(
      pathsEntry(
        BASE_FILE,
        '{ "extends": "./x.json", "compilerOptions": { "baseUrl": ".", "paths": {} } }',
        TARGET,
      ),
    ).toStrictEqual({
      kind: 'added',
      text: `{ "extends": "./x.json", "compilerOptions": { "baseUrl": ".", "paths": { ${ENTRY} } } }`,
    });
    const hidden = 'its baseUrl or extends hides where paths start';
    const invalid = 'it is not valid JSON';
    const notObject = 'compilerOptions or paths is not one object';
    for (const [text, reason] of [
      [config({ baseUrl: '..' }), hidden],
      [config({ baseUrl: '/src' }), hidden],
      [config({ baseUrl: '${configDir}' }), hidden],
      [config({ baseUrl: 'C:/src' }), hidden],
      [config({ baseUrl: 'libs\\src' }), hidden],
      [config({ baseUrl: '' }), hidden],
      [config({ baseUrl: null }), hidden],
      ['{"extends":"./x.json"}', hidden],
      ['{"extends":"./x.json","compilerOptions":{"baseUrl":"."}}', hidden],
      ['{"extends":"./x.json","compilerOptions":{"paths":{}}}', hidden],
      ['', 'it holds no object'],
      ['{', invalid],
      ['{"compilerOptions":null}', notObject],
      ['{"compilerOptions":{"paths":[]}}', notObject],
      ['{"compilerOptions":{},"compilerOptions":{}}', notObject],
      [
        config({ paths: { [KEY]: ['./other/*.ts'] } }),
        'its paths already map @acme/airlocks to another place',
      ],
      [
        config({ paths: { [KEY]: ['./libs/airlocks/src/*'] } }),
        'its path for @acme/airlocks does not end in /*.ts',
      ],
      [
        config({ baseUrl: 'apps', paths: { [KEY]: [VALUE] } }),
        'its paths already map @acme/airlocks to another place',
      ],
    ] as const) {
      expect(pathsEntry(BASE_FILE, text, TARGET), text).toStrictEqual({ kind: 'refused', reason });
    }
  });

  it(
    '[PTE-08] the project type-checks with the added entry, and with an existing entry that ends in a star',
    async () => {
      const nodenext = { module: 'nodenext', moduleResolution: 'nodenext' };
      const bundler = { module: 'esnext', moduleResolution: 'bundler' };
      const starPaths = { paths: { [KEY]: ['./libs/airlocks/src/*'] } };
      for (const { name, options, expected } of [
        { name: 'nodenext', options: nodenext, expected: NAMED_IMPORT },
        { name: 'bundler', options: bundler, expected: NAMED_IMPORT },
        { name: 'star entry', options: { ...nodenext, ...starPaths }, expected: PATH_IMPORT },
      ]) {
        const dir = await makeProject({
          [BASE_FILE]: config({
            target: 'es2023',
            lib: ['es2024', 'esnext.disposable', 'dom'],
            customConditions: ['@better-effect/source'],
            types: [],
            strict: true,
            noEmit: true,
            allowImportingTsExtensions: true,
            skipLibCheck: true,
            ...options,
          }),
          [ROOT_FILE]: JSON.stringify({ extends: EXTENDS_BASE, include: ['apps', 'libs'] }),
          'package.json': '{"name":"@acme/root","type":"module"}',
          'nx.json': '{}',
          [APP_MAIN]: `${START_IMPORT}\n\nexport const failure = UnknownFailure;\n`,
        });
        await generateLibrary(realPorts, await projectInfo(dir));
        await linkWorkspace(dir, ['core']);
        const main = await readFileText(dir, APP_MAIN);
        const ran = await realPorts.exec.run(
          process.execPath,
          [tscPath, '--noEmit', '-p', ROOT_FILE],
          dir,
        );
        expect(
          { line: main.split('\n')[0], code: ran.code, output: ran.stdout + ran.stderr },
          name,
        ).toStrictEqual({ line: expected, code: 0, output: '' });
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[PTE-09] init names the config that it uses, or the reason why it refuses it', async () => {
    const start = 'init: airlocks = libs/airlocks as @acme/airlocks (evidence: nx.json;';
    const byName = `${start} files import it by name through paths in tsconfig.base.json; to keep them in airlocks set "better-effect".init.layout to single-app)`;
    const byPath = `${start} no workspace pattern covers it, so files import it by relative path)`;
    const end = 'so files import @acme/airlocks by relative path';
    await expect(airlockLines({ [BASE_PATH]: '{}' })).resolves.toStrictEqual([byName]);
    await expect(airlockLines({ [BASE_PATH]: '{' })).resolves.toStrictEqual([
      byPath,
      `init: tsconfig.base.json: it is not valid JSON, ${end}`,
    ]);
    await expect(airlockLines({ [BASE_PATH]: '{}', [ROOT_PATH]: '{}' })).resolves.toStrictEqual([
      byPath,
      `init: tsconfig.base.json: tsconfig.json hides its paths or cannot be read, ${end}`,
    ]);
  });

  it('[PTE-10] the repair of an unknown failure imports by the mapped name', async () => {
    const world = nxWorld({ [BASE_PATH]: '{}' });
    const airlocks = await valueOfOp(readAirlockPlacement('/p', project.packageJSON, world.ports));
    const source = [
      "import { airlock } from '@better-effect/core';",
      'export const call = (url: string) =>',
      '  airlock({ classify: (cause) => cause })(() => fetch(url));',
      '',
    ].join('\n');
    const at = locate(source, '=> cause');
    const fixed = fixUnknownFailure(
      source,
      [
        {
          file: APP_MAIN,
          line: at.line,
          column: at.column + '=> '.length,
          code: 2322,
          message: "Type 'unknown' is not assignable to type 'FetchFailed'.",
        },
      ],
      { file: APP_MAIN, importStyle: 'packages', extension: '.ts', airlocks },
    );
    expect(fixed.text?.split('\n')[0]).toBe(
      `import { airlock } from '@better-effect/core'; ${NAMED_IMPORT}`,
    );
  });

  it('[PTE-11] a rejected rename of the config stops the run, and the next run adds the entry', async () => {
    const world = nxWorld({ [BASE_PATH]: STRICT_BEFORE });
    const ports: Ports = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        rename: async (from, to) =>
          to === BASE_PATH
            ? Promise.reject(Object.assign(new Error('rename denied'), { code: 'EACCES' }))
            : world.ports.fs.rename(from, to),
      },
    };
    await expect(generateLibrary(ports)).rejects.toThrow('rename denied');
    expect(world.files.get(BASE_PATH)).toBe(STRICT_BEFORE);
    expect([...world.files.keys()].filter((path) => path.startsWith('/p/tsconfig'))).toStrictEqual([
      BASE_PATH,
    ]);
    await expect(generateLibrary(world.ports)).resolves.toStrictEqual([BASE_FILE]);
    expect(world.files.get(BASE_PATH)).toBe(STRICT_AFTER);
    expect(mainOf(world)).toBe(NAMED_IMPORT);
  });

  it('[PTE-12] [regression] a linked or unreadable config is not edited, and files import by path (R10)', async () => {
    const root = JSON.stringify({ extends: EXTENDS_BASE });
    for (const bad of [BASE_PATH, ROOT_PATH]) {
      for (const failure of ['link', 'read'] as const) {
        const world = nxWorld({ [BASE_PATH]: '{}', [ROOT_PATH]: root });
        const { fs } = world.ports;
        const ports: Ports = {
          ...world.ports,
          fs: {
            ...fs,
            realpath: async (path) =>
              Promise.resolve(failure === 'link' && path === bad ? '/outside' : path),
            readText: async (path) =>
              failure === 'read' && path === bad
                ? Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' }))
                : fs.readText(path),
          },
        };
        await generateLibrary(ports);
        expect(mainOf(world), `${bad} ${failure}`).toBe(PATH_IMPORT);
        expect(configWrites(world), `${bad} ${failure}`).toStrictEqual([]);
      }
    }
  });

  it('[PTE-13] tsconfig.json takes the entry only when no tsconfig.base.json exists (R2)', async () => {
    const alone = nxWorld({ [ROOT_PATH]: STRICT_BEFORE });
    await generateLibrary(alone.ports);
    expect(alone.files.get(ROOT_PATH)).toBe(STRICT_AFTER);
    expect(mainOf(alone)).toBe(NAMED_IMPORT);
    const broken = nxWorld({ [BASE_PATH]: '{', [ROOT_PATH]: STRICT_BEFORE });
    await generateLibrary(broken.ports);
    expect(broken.files.get(ROOT_PATH)).toBe(STRICT_BEFORE);
    expect(broken.files.get(BASE_PATH)).toBe('{');
    expect(mainOf(broken)).toBe(PATH_IMPORT);
  });

  it('[PTE-14] the base file is used only when tsconfig.json takes its paths (R12)', async () => {
    const withEntry = config({ paths: { [KEY]: [VALUE] } });
    for (const [root, isTaken] of [
      [JSON.stringify({ extends: EXTENDS_BASE }), true],
      [JSON.stringify({ extends: EXTENDS_BASE, compilerOptions: { strict: true } }), true],
      ['{}', false],
      [JSON.stringify({ extends: './tsconfig.other.json' }), false],
      [JSON.stringify({ extends: [EXTENDS_BASE] }), false],
      [JSON.stringify({ extends: EXTENDS_BASE, compilerOptions: { paths: {} } }), false],
      [JSON.stringify({ extends: EXTENDS_BASE, compilerOptions: { baseUrl: '.' } }), false],
      [JSON.stringify({ extends: EXTENDS_BASE, compilerOptions: null }), false],
      ['{', false],
    ] as const) {
      for (const [before, added] of [
        ['{}', EMPTY_AFTER],
        [withEntry, withEntry],
      ] as const) {
        const world = nxWorld({ [BASE_PATH]: before, [ROOT_PATH]: root });
        await generateLibrary(world.ports);
        const label = `${root} over ${before}`;
        expect(mainOf(world), label).toBe(isTaken ? NAMED_IMPORT : PATH_IMPORT);
        expect(world.files.get(BASE_PATH), label).toBe(isTaken ? added : before);
        expect(world.files.get(ROOT_PATH), label).toBe(root);
      }
    }
  });

  it('[PTE-15] a config that changes before the write stops the run and is not written (R11)', async () => {
    const world = nxWorld({ [BASE_PATH]: STRICT_BEFORE });
    const { fs } = world.ports;
    const ports: Ports = {
      ...world.ports,
      fs: {
        ...fs,
        readText: async (path) =>
          path === BASE_PATH && world.files.has(LIBRARY_PATH)
            ? Promise.resolve('{')
            : fs.readText(path),
      },
    };
    await expect(generateLibrary(ports)).rejects.toThrow(
      `Config changed during generation: ${BASE_PATH}`,
    );
    expect(configWrites(world)).toStrictEqual([]);
    expect(world.files.get(BASE_PATH)).toBe(STRICT_BEFORE);
  });
});
