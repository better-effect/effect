import { afterAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { parser } from 'typescript-eslint';
import { basename, join } from 'node:path';
import ts from 'typescript';
import { runCheckCommand } from '../src/check.ts';
import {
  LEFT_SCHEMA_NOT_PLAIN,
  LEFT_SCHEMA_NO_TEST_FOLDER,
  LEFT_SCHEMA_OUTER_NAME,
  LEFT_SCHEMA_SHAPE,
  LEFT_SCHEMA_TARGET_EXISTS,
  LEFT_SCHEMA_TARGET_NOT_SELECTED,
  LEFT_SCHEMA_TYPE_CHECK,
  SUGGEST_EXTRACT_RULE,
} from '../src/check/fix-sites.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  fixtureProject,
  rewrite,
  usePipelineTimeout,
} from './support/check-fix-sites.ts';
import type { Rewritten } from './support/check-fix-sites.ts';
import {
  failingWritePorts,
  listDir,
  loadRealPlugin,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const EARLIER = 'test/0.spec.ts';
const FILE = 'test/a.spec.ts';
const MODULE = 'test/airlocks/a-schemas.ts';
const MARK = 'mechanical (allow-list)';

const ZOD = "import { z } from 'zod';";
const USE = "import { use } from './use.ts';";
const MOVED = "import { third } from './airlocks/a-schemas.ts';";

function textOf(...lines: readonly string[]): string {
  return [...lines, ''].join('\n');
}

const LIBRARY: Readonly<Record<string, string>> = {
  'node_modules/zod/package.json': JSON.stringify({
    name: 'zod',
    version: '4.0.0',
    types: './index.d.ts',
  }),
  'node_modules/zod/index.d.ts': textOf(
    'export interface Schema {',
    '  describe(text: string): Schema;',
    '  min(value: number): Schema;',
    '  refine(check: () => boolean): Schema;',
    '}',
    'export declare const z: {',
    '  string(): Schema;',
    '  number(): Schema;',
    '  literal(value: unknown): Schema;',
    '  object(shape: object): Schema;',
    '  config(options: object): void;',
    '};',
    'export default z;',
  ),
};

const HELPERS: Readonly<Record<string, string>> = {
  'test/use.ts': textOf('export const use = (value: unknown): unknown => value;'),
};

const TWO_STRINGS = textOf(
  ZOD,
  'const one = z.string();',
  'const two = z.string();',
  'void [one, two];',
);

const PAIRS = textOf(
  ZOD,
  'const one = z.string();',
  'const two = z.string();',
  "const three = z.literal('a');",
  "const four = z.literal('b');",
  'const five = z.number();',
  'const six = z.number();',
  'void [one, two, three, four, five, six];',
);

const THREE = textOf(
  ZOD,
  'const first = z.string();',
  'const second = z.string();',
  'const third = z.string();',
  'void [first, second, third];',
);

const THREE_AFTER = textOf(
  ZOD,
  MOVED,
  'const first = z.string();',
  'const second = z.string();',
  'void [first, second, third];',
);

const THIRD_MODULE = textOf(ZOD, '', 'export const third = z.string();');

async function project(
  files: Readonly<Record<string, string>>,
  library: Readonly<Record<string, string>> = LIBRARY,
): Promise<string> {
  return fixtureProject({ ...library, ...HELPERS, ...files });
}

function siteLines(result: { readonly lines: readonly string[] }): readonly string[] {
  return result.lines.filter(
    (line) => line.startsWith('check --fix: ') && line.includes(` ${SUGGEST_EXTRACT_RULE}: `),
  );
}

function siteLineOf(file: string, line: number, outcome: string): string {
  return `check --fix: ${file}:${String(line)} ${SUGGEST_EXTRACT_RULE}: ${outcome}`;
}

function leftLine(file: string, line: number, reason: string): string {
  return siteLineOf(file, line, `left for the agent: ${reason}`);
}

async function exists(dir: string, file: string): Promise<boolean> {
  return nodeFs.exists(join(dir, file));
}

async function assertUnchanged(
  dir: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [file, text] of Object.entries(files)) {
    await expect(readFileText(dir, file)).resolves.toBe(text);
  }
}

function typeErrorsOf(dir: string): readonly string[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(dir, 'tsconfig.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  if (parsed === undefined) return ['the config file cannot be read'];
  const program = ts.createIncrementalProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
  });
  return [...program.getOptionsDiagnostics(), ...program.getSemanticDiagnostics()].map(
    ({ file, code, messageText }) => {
      const message = typeof messageText === 'string' ? messageText : messageText.messageText;
      return `${basename(file?.fileName ?? '')} ${String(code)} ${message}`;
    },
  );
}

async function extractReports(dir: string): Promise<number> {
  const plugin = await loadRealPlugin();
  const eslint = new ESLint({
    cwd: dir,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { be: plugin },
        rules: { 'be/suggest-extract': 'error' },
        languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: dir } },
      },
    ],
  });
  const results = await eslint.lintFiles([join(dir, 'test', '**', '*.ts')]);
  return results.reduce((total, result) => total + result.messages.length, 0);
}

async function fixWith(dir: string, ports: Ports): Promise<Omit<Rewritten, 'text'>> {
  return valueOfOp(runCheckCommand(['--fix', '--yes'], await projectInfo(dir), ports));
}

function composite(members: object): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'es2023',
      lib: ['es2024'],
      module: 'nodenext',
      moduleResolution: 'nodenext',
      types: [],
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      skipLibCheck: true,
      composite: true,
    },
    ...members,
  });
}

const SHAPES: readonly (readonly [string, string])[] = [
  ['an exported constant', textOf(ZOD, 'export const third = z.string();')],
  ['a constant with a type', textOf(ZOD, 'const third: unknown = z.string();', 'void third;')],
  ['a destructured constant', textOf(ZOD, 'const [third] = [z.string()];', 'void third;')],
  ['a call in a function', textOf(ZOD, 'function third() { return z.string(); }', 'void third;')],
  ['a `let`', textOf(ZOD, 'let third = z.string();', 'void third;')],
  [
    'a declaration with a comment',
    textOf(ZOD, '// the name', 'const third = z.string();', 'void third;'),
  ],
  ['a default import', textOf("import z from 'zod';", 'const third = z.string();', 'void third;')],
];

const NOT_PLAIN: readonly (readonly [string, string])[] = [
  ['`import.meta`', 'const third = z.string().describe(import.meta.url);'],
  ['a function argument', 'const third = z.string().refine(() => true);'],
  ['a global', 'const third = z.number().min(Number.MAX_SAFE_INTEGER);'],
  ['a `new` expression', 'const third = z.literal(new Date());'],
];

const OUTER: readonly (readonly [string, string])[] = [
  ['a `let` of the file', "let label = 'name';"],
  ['an imported name', "import { label } from './labels.ts';"],
];

describe('check --fix on a repeated schema call', () => {
  it('[CSM-01] moves the third schema into a module in a folder that did not exist', async () => {
    const dir = await project({ [FILE]: THREE });
    const before = typeErrorsOf(dir);
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(THREE_AFTER);
    await expect(readFileText(dir, MODULE)).resolves.toBe(THIRD_MODULE);
    expect(siteLines(result)).toEqual([siteLineOf(FILE, 4, MARK)]);
    expect(result.lines.slice(0, 2)).toEqual([
      `fixed: ${FILE} (schema-calls)`,
      `fixed: ${MODULE} (schema-calls)`,
    ]);
    expect(typeErrorsOf(dir)).toEqual(before);
  });

  const IMPORTS: readonly (readonly [string, readonly string[]])[] = [
    ['before another import', [ZOD, USE]],
    ['as the last import', [USE, ZOD]],
  ];

  for (const [place, imports] of IMPORTS) {
    it(`[CSM-02] removes the unused library import that stands ${place}`, async () => {
      const dir = await project({
        [EARLIER]: TWO_STRINGS,
        [FILE]: textOf(...imports, 'const third = z.string();', 'use(third);'),
      });
      const result = await rewrite(dir, FILE);
      expect(result.text).toBe(textOf(USE, MOVED, 'use(third);'));
      await expect(readFileText(dir, MODULE)).resolves.toBe(THIRD_MODULE);
    });
  }

  it('[CSM-02] keeps the library import while a call remains', async () => {
    const dir = await project({ [FILE]: THREE });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(THREE_AFTER);
  });

  it('[CSM-03] moves a constant together with the moved constant that it uses', async () => {
    const dir = await project({
      [EARLIER]: textOf(
        ZOD,
        'const one = z.string();',
        'const two = z.string();',
        'const three = z.object({});',
        'const four = z.object({});',
        'void [one, two, three, four];',
      ),
      [FILE]: textOf(
        USE,
        ZOD,
        'const name = z.string();',
        'const user = z.object({ inner: name });',
        'use(user);',
        'use(name);',
      ),
    });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(
      textOf(
        USE,
        "import { name, user } from './airlocks/a-schemas.ts';",
        'use(user);',
        'use(name);',
      ),
    );
    await expect(readFileText(dir, MODULE)).resolves.toBe(
      textOf(
        ZOD,
        '',
        'export const name = z.string();',
        'export const user = z.object({ inner: name });',
      ),
    );
  });

  it('[CSM-04] counts the calls over all test files', async () => {
    const one = textOf(ZOD, 'const value = z.string();', 'void value;');
    const dir = await project({
      'test/a.spec.ts': one,
      'test/b.spec.ts': one,
      'test/c.spec.ts': one,
    });
    const result = await rewrite(dir, 'test/c.spec.ts');
    expect(result.text).toBe(
      textOf("import { value } from './airlocks/c-schemas.ts';", 'void value;'),
    );
    await assertUnchanged(dir, { 'test/a.spec.ts': one, 'test/b.spec.ts': one });
    expect(siteLines(result)).toEqual([siteLineOf('test/c.spec.ts', 2, MARK)]);
  });

  for (const [title, source] of SHAPES) {
    it(`[CSM-05] leaves ${title} for the agent`, async () => {
      const files = { [EARLIER]: TWO_STRINGS, [FILE]: source };
      const dir = await project(files);
      const result = await rewrite(dir, FILE);
      const line = source.split('\n').findIndex((text) => text.includes('z.string()')) + 1;
      expect(siteLines(result)).toEqual([leftLine(FILE, line, LEFT_SCHEMA_SHAPE)]);
      await assertUnchanged(dir, files);
      await expect(exists(dir, MODULE)).resolves.toBe(false);
    });
  }

  for (const [title, declared] of OUTER) {
    it(`[CSM-06] leaves a schema that uses ${title}`, async () => {
      const files = {
        [EARLIER]: PAIRS,
        'test/labels.ts': textOf("export const label = 'name';"),
        [FILE]: textOf(ZOD, declared, 'const third = z.literal(label);', 'void third;'),
      };
      const dir = await project(files);
      const result = await rewrite(dir, FILE);
      expect(siteLines(result)).toEqual([leftLine(FILE, 3, LEFT_SCHEMA_OUTER_NAME)]);
      await assertUnchanged(dir, files);
      await expect(exists(dir, MODULE)).resolves.toBe(false);
    });
  }

  it('[CSM-07] leaves a schema of a file that is in no test folder', async () => {
    const files = { 'src/0.spec.ts': TWO_STRINGS, 'src/a.spec.ts': THREE };
    const dir = await project(files);
    const result = await rewrite(dir, 'src/a.spec.ts');
    expect(siteLines(result)).toEqual(
      [2, 3, 4].map((line) => leftLine('src/a.spec.ts', line, LEFT_SCHEMA_NO_TEST_FOLDER)),
    );
    await assertUnchanged(dir, files);
  });

  it('[CSM-08] leaves a schema when the target module exists', async () => {
    const files = { [FILE]: THREE, [MODULE]: textOf('export const other = 1;') };
    const dir = await project(files);
    const result = await rewrite(dir, FILE);
    expect(siteLines(result)).toEqual([leftLine(FILE, 4, LEFT_SCHEMA_TARGET_EXISTS)]);
    await assertUnchanged(dir, files);
  });

  it('[CSM-09] leaves a schema when the target module is outside the file arguments', async () => {
    const files = { [EARLIER]: TWO_STRINGS, [FILE]: THREE };
    const dir = await project(files);
    const result = await rewrite(dir, FILE, [EARLIER, FILE]);
    expect(siteLines(result)).toContain(leftLine(FILE, 4, LEFT_SCHEMA_TARGET_NOT_SELECTED));
    expect(siteLines(result).some((line) => line.endsWith(MARK))).toBe(false);
    await assertUnchanged(dir, files);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-10] gives a shared target name to the first file only', async () => {
    const second = textOf(ZOD, 'const fourth = z.string();', 'void fourth;');
    const dir = await project({ [FILE]: THREE, 'test/a.test.ts': second });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(THREE_AFTER);
    await expect(readFileText(dir, MODULE)).resolves.toBe(THIRD_MODULE);
    await expect(readFileText(dir, 'test/a.test.ts')).resolves.toBe(second);
    expect(siteLines(result)).toContain(leftLine('test/a.test.ts', 2, LEFT_SCHEMA_TARGET_EXISTS));
  });

  it('[CSM-11] leaves nothing for the rule suggest-extract to report', async () => {
    const dir = await project({ [FILE]: THREE });
    await expect(extractReports(dir)).resolves.toBe(1);
    await rewrite(dir, FILE);
    await expect(extractReports(dir)).resolves.toBe(0);
  });

  it('[CSM-12] changes nothing on a second run', async () => {
    const dir = await project({ [FILE]: THREE });
    const first = await rewrite(dir, FILE);
    const second = await rewrite(dir, FILE);
    expect(first.text).toBe(THREE_AFTER);
    expect(second.text).toBe(THREE_AFTER);
    await expect(readFileText(dir, MODULE)).resolves.toBe(THIRD_MODULE);
    expect(siteLines(second)).toEqual([]);
  });

  it('[CSM-13] [regression] gives no line for two calls, another library or an airlock', async () => {
    const files = {
      [FILE]: textOf(
        ZOD,
        "import { q } from 'other';",
        'const one = z.string();',
        'const two = z.string();',
        'const three = q.text();',
        'const four = q.text();',
        'const five = q.text();',
        'void [one, two, three, four, five];',
      ),
      'test/airlocks/kept.ts': textOf(
        ZOD,
        'export const a = z.number();',
        'export const b = z.number();',
        'export const c = z.number();',
      ),
    };
    const dir = await project(files);
    const result = await rewrite(dir, FILE);
    expect(siteLines(result)).toEqual([]);
    await assertUnchanged(dir, files);
  });

  for (const [title, declaration] of NOT_PLAIN) {
    it(`[CSM-14] leaves a schema with ${title}`, async () => {
      const files = { [EARLIER]: PAIRS, [FILE]: textOf(ZOD, declaration, 'void third;') };
      const dir = await project(files);
      const result = await rewrite(dir, FILE);
      expect(siteLines(result)).toEqual([leftLine(FILE, 2, LEFT_SCHEMA_NOT_PLAIN)]);
      await assertUnchanged(dir, files);
      await expect(exists(dir, MODULE)).resolves.toBe(false);
    });
  }

  it('[CSM-14] moves nothing from a file with a library statement', async () => {
    const files = {
      [EARLIER]: TWO_STRINGS,
      [FILE]: textOf(ZOD, 'z.config({});', 'const third = z.string();', 'void third;'),
    };
    const dir = await project(files);
    const result = await rewrite(dir, FILE);
    expect(siteLines(result)).toEqual([leftLine(FILE, 3, LEFT_SCHEMA_NOT_PLAIN)]);
    await assertUnchanged(dir, files);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-15] leaves a schema when the `files` list does not name the module', async () => {
    const files = { [FILE]: THREE };
    const dir = await project({
      ...files,
      'tsconfig.json': composite({ files: [FILE] }),
    });
    const result = await rewrite(dir, FILE);
    expect(siteLines(result)).toEqual([leftLine(FILE, 4, LEFT_SCHEMA_TYPE_CHECK)]);
    await assertUnchanged(dir, files);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-16] moves a schema in a composite project that includes the module', async () => {
    const dir = await project({
      [FILE]: THREE,
      'tsconfig.json': composite({ include: ['test/**/*.ts'] }),
    });
    const before = typeErrorsOf(dir);
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(THREE_AFTER);
    await expect(readFileText(dir, MODULE)).resolves.toBe(THIRD_MODULE);
    expect(typeErrorsOf(dir)).toEqual(before);
  });

  it('[CSM-17] stops before any write when the port has no createDir', async () => {
    const dir = await project({ [FILE]: THREE });
    const outcome = await fixWith(dir, { ...realPorts, fs: { ...nodeFs, createDir: undefined } });
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain('createDir');
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-18] stops before any write when createDir rejects', async () => {
    const dir = await project({ [FILE]: THREE });
    const createDir = async (): Promise<boolean> => Promise.reject(new Error('no new folders'));
    const outcome = await fixWith(dir, { ...realPorts, fs: { ...nodeFs, createDir } });
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain('no new folders');
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-19] leaves the test file as it is when the module cannot be written', async () => {
    const dir = await project({ [FILE]: THREE });
    const outcome = await fixWith(
      dir,
      failingWritePorts((path) => path.includes('a-schemas.ts')),
    );
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain(`could not write ${MODULE}`);
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });

  it('[CSM-20] removes the new module when the test file cannot be written', async () => {
    const dir = await project({ [FILE]: THREE });
    const outcome = await fixWith(
      dir,
      failingWritePorts((path) => path.includes(FILE)),
    );
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain(`could not write ${FILE}`);
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(listDir(dir, 'test/airlocks')).resolves.toEqual([]);
  });

  it('[CSM-20] keeps a module that another program changed before the failure', async () => {
    const dir = await project({ [FILE]: THREE });
    const theirs = textOf('export const theirs = 1;');
    const rename = async (from: string, to: string): Promise<void> => {
      if (!to.endsWith(FILE)) return nodeFs.rename(from, to);
      await nodeFs.writeText(join(dir, MODULE), theirs);
      return Promise.reject(new Error('rename refused'));
    };
    const outcome = await fixWith(dir, { ...realPorts, fs: { ...nodeFs, rename } });
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain(`could not write ${FILE}`);
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(readFileText(dir, MODULE)).resolves.toBe(theirs);
  });

  it('[CSM-21] leaves a schema when the library is not installed', async () => {
    const dir = await project({ [FILE]: THREE }, {});
    const result = await rewrite(dir, FILE);
    expect(siteLines(result)).toEqual([leftLine(FILE, 4, LEFT_SCHEMA_TYPE_CHECK)]);
    await expect(readFileText(dir, FILE)).resolves.toBe(THREE);
    await expect(exists(dir, MODULE)).resolves.toBe(false);
  });
});
