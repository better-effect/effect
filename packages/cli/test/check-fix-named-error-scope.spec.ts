import { relative, sep } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import { collectMechanicalFixes } from '../src/check/fix.ts';
import type { FileEdit, FixContext, FixGenerator } from '../src/check/fix.ts';
import { missingNamedErrorGenerator } from '../src/check/named-error-generator.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { FIND_SOURCE, coreProject, generate } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };

const OTHER_FILE_COUNT = 50;

const OP_IMPORT = "import { op } from '@better-effect/core';";
const NAMED_ERROR_IMPORT = "import { NamedError, op } from '@better-effect/core';";
const CLASS_LINE = "class NotFound extends NamedError('NotFound')<{ id: string }> {}";
const FIXED_FIND = FIND_SOURCE.replace(OP_IMPORT, `${NAMED_ERROR_IMPORT}\n${CLASS_LINE}\n`);

const OUTSIDE_CONFIG = FIXTURE_TSCONFIG.replace(
  '"include":["src","airlocks","*.ts"]',
  '"include":["lib"]',
);

function importingSource(from: string, fields: string): string {
  return [
    OP_IMPORT,
    `import { id } from '${from}';`,
    "export const find = op<{ errors: NotFound }>('find')(async (c) => {",
    `  return c.fail(new NotFound({ ${fields} }));`,
    '});',
    '',
  ].join('\n');
}

const FAR_SOURCE = "export const id = 'user-1';\n";

const NEAR_SOURCE = "export { id } from './deep/far.ts';\n";

const GLOBALS_SOURCE = [
  'interface Region {',
  '  code: string;',
  '}',
  'declare const region: Region;',
  '',
].join('\n');

const OTHER_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Array.from({ length: OTHER_FILE_COUNT }, (_, index) => [
    `src/other-${String(index)}.ts`,
    `export const other = ${String(index)};\n`,
  ]),
);

async function readsBeforeAnswer(dir: string, scope: string): Promise<readonly string[]> {
  const seen = new Set<string>();
  const ports: Ports = {
    ...realPorts,
    exec: { run: async () => Promise.resolve(OK) },
    fs: {
      ...realPorts.fs,
      readText: async (path) => {
        seen.add(relative(dir, path).split(sep).join('/'));
        return realPorts.fs.readText(path);
      },
    },
  };
  const before: string[] = [];
  await valueOfOp(
    runCheckCommand(['--fix', scope], await projectInfo(dir), ports, {
      env: { PATH: '' },
      interaction: {
        interactive: true,
        ask: async () => {
          before.push(...seen);
          return Promise.resolve('y');
        },
      },
    }),
  );
  return before.toSorted();
}

async function expectNamedFileFixed(main: string): Promise<void> {
  const dir = await coreProject({
    'tsconfig.json': OUTSIDE_CONFIG,
    'lib/main.ts': main,
    'src/find.ts': FIND_SOURCE,
  });
  const texts = await generate(dir, ['src/find.ts']);
  expect([...texts.keys()]).toStrictEqual(['src/find.ts']);
  expect(texts.get('src/find.ts')).toBe(FIXED_FIND);
}

describe(
  'check --fix missing named error generator under a scope',
  () => {
    it('[NE-17] a named file reads only what it reaches and the declaration files', async () => {
      const dir = await coreProject({
        'src/a.ts': importingSource('./near.ts', 'id, region'),
        'src/near.ts': NEAR_SOURCE,
        'src/deep/far.ts': FAR_SOURCE,
        'src/globals.d.ts': GLOBALS_SOURCE,
        ...OTHER_FILES,
      });
      const reads = await readsBeforeAnswer(dir, 'src/a.ts');
      expect(reads).toStrictEqual([
        'src/a.ts',
        'src/deep/far.ts',
        'src/globals.d.ts',
        'src/near.ts',
        'tsconfig.json',
      ]);
      expect(await readFileText(dir, 'src/a.ts')).toContain('<{ id: string; region: Region }>');
    });

    it('[NE-18] a folder scope types and edits only the files below the folder', async () => {
      const dir = await coreProject({
        'src/one/a.ts': FIND_SOURCE,
        'src/one/deep/b.ts': FIND_SOURCE,
        'src/two/c.ts': FIND_SOURCE,
      });
      const reads = await readsBeforeAnswer(dir, 'src/one');
      expect(reads).toStrictEqual(['src/one/a.ts', 'src/one/deep/b.ts', 'tsconfig.json']);
      expect(await readFileText(dir, 'src/one/a.ts')).toBe(FIXED_FIND);
      expect(await readFileText(dir, 'src/one/deep/b.ts')).toBe(FIXED_FIND);
      expect(await readFileText(dir, 'src/two/c.ts')).toBe(FIND_SOURCE);
    });

    it('[NE-19] [regression] a named file outside include still gets the class', async () => {
      await expectNamedFileFixed("export { find } from '../src/find.ts';\n");
    });

    it('[NE-20] a named file that no configured file imports gets the class', async () => {
      await expectNamedFileFixed('export const main = 1;\n');
    });

    it('[NE-21] [regression] a staged text of an imported file is what gets typed', async () => {
      const dir = await coreProject({
        'src/a.ts': importingSource('./deep/far.ts', 'id'),
        'src/deep/far.ts': FAR_SOURCE,
      });
      const stage: FixGenerator = {
        id: 'stage',
        generate: async ({ read }: FixContext): Promise<readonly FileEdit[]> => {
          const text = await read('src/deep/far.ts');
          if (text === undefined) return [];
          return [{ file: 'src/deep/far.ts', text: text.replace("'user-1'", '42') }];
        },
      };
      const fixes = await valueOfOp(
        collectMechanicalFixes(dir, realPorts, [stage, missingNamedErrorGenerator], ['src/a.ts']),
      );
      expect(fixes.texts.get('src/a.ts')).toContain('<{ id: number }>');
    });
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
