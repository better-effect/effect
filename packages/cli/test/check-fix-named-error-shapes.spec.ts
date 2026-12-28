import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { FileEdit, FixContext, FixGenerator } from '../src/check/fix.ts';
import { FIX_GENERATORS } from '../src/check/fix.ts';
import {
  MISSING_NAMED_ERROR_ID,
  missingNamedErrorGenerator,
} from '../src/check/named-error-generator.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  FIND_SOURCE,
  coreProject,
  diagnosticsOf,
  generate,
} from './support/named-error-fixtures.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };

const quietPorts: Ports = { ...realPorts, exec: { run: async () => Promise.resolve(OK) } };

const NAMED_ERROR_IMPORT = "import { NamedError, op } from '@better-effect/core';";
const OP_IMPORT = "import { op } from '@better-effect/core';";

const NE01_CLASS = "class NotFound extends NamedError('NotFound')<{ id: string }> {}";
const NE01_TEXT = FIND_SOURCE.replace(OP_IMPORT, `${NAMED_ERROR_IMPORT}\n${NE01_CLASS}\n`);

const OUTSIDE_CONFIG = FIXTURE_TSCONFIG.replace(
  '"include":["src","airlocks","*.ts"]',
  '"include":["lib"]',
);

const NE10_HEAD = [
  OP_IMPORT,
  '',
  'interface Top {',
  '  x: number;',
  '}',
  '',
  'interface Same {',
  '  top: 1;',
  '}',
  '',
  'class Box<T> {',
  '  constructor(readonly value: T) {}',
  '}',
  '',
];

const NE10_BODY = [
  "export const shapes = op<{ errors: Mixed }>('shapes')(async (c) => {",
  '  interface Local {',
  '    a: 1;',
  '  }',
  '  interface Same {',
  '    top: 1;',
  '  }',
  '  enum Inner {',
  "    A = 'A',",
  '  }',
  '  interface BodyHidden {',
  '    b: 2;',
  '  }',
  '  const make = (): BodyHidden => ({ b: 2 });',
  '  const odd = true;',
  '  const local: Local = { a: 1 };',
  '  const same: Same = { top: 1 };',
  '  const top: Top = { x: 1 };',
  '  return c.fail(',
  '    new Mixed({',
  '      local,',
  '      same,',
  '      top,',
  '      boxLocal: new Box(local),',
  '      boxTop: new Box(top),',
  "      asUnion: 'a' as 'a' | 'b',",
  '      made: make(),',
  '      arrLocal: [local],',
  '      objLocal: { local },',
  '      inner: Inner.A,',
  '      boxCtor: Box,',
  '      maker: make,',
  '      nothing: null,',
  '      emptyArr: [],',
  '      big: 1n,',
  '      roArr: [1, 2] as readonly number[],',
  "      constTup: [1, 'a'] as const,",
  "      either: odd ? 1 : 'x',",
  '    }),',
  '  );',
  '});',
  '',
];

const NE10_CLASS =
  "class Mixed extends NamedError('Mixed')<{ local: unknown; same: unknown; top: Top; boxLocal: unknown; boxTop: Box<Top>; asUnion: string; made: unknown; arrLocal: unknown; objLocal: unknown; inner: unknown; boxCtor: typeof Box; maker: unknown; nothing: null; emptyArr: unknown; big: bigint; roArr: readonly number[]; constTup: unknown; either: string | number }> {}";

const NE10_SOURCE = [...NE10_HEAD, ...NE10_BODY].join('\n');

const NE10_TEXT = [NAMED_ERROR_IMPORT, ...NE10_HEAD.slice(1), NE10_CLASS, '', ...NE10_BODY].join(
  '\n',
);

const NE11_SOURCE = [
  OP_IMPORT,
  '',
  "export const generic = op<{ errors: Generic }>('generic')(async (c) => {",
  '  async function pick<V>(v: V): Promise<never> {',
  '    return c.fail(new Generic({ v }));',
  '  }',
  '  return pick(1);',
  '});',
  '',
].join('\n');

const NE11_TEXT = NE11_SOURCE.replace(OP_IMPORT, NAMED_ERROR_IMPORT).replace(
  'export const generic',
  "class Generic extends NamedError('Generic')<{ v: unknown }> {}\n\nexport const generic",
);

const TSX_SOURCE = [
  OP_IMPORT,
  "export const view = op<{ errors: Missing }>('view')(async (c) => {",
  "  return c.fail(new Missing({ id: 'x' }));",
  '});',
  '',
].join('\n');

const TSX_TEXT = TSX_SOURCE.replace(
  OP_IMPORT,
  `${NAMED_ERROR_IMPORT}\nclass Missing extends NamedError('Missing')<{ id: string }> {}\n`,
);

const CRLF_SOURCE = FIND_SOURCE.replaceAll('\n', '\r\n');

const CRLF_TEXT = NE01_TEXT.replaceAll('\n', '\r\n');

const OUTSIDE_MAIN = "export { find } from '../src/find.ts';\n";

const FIRST_SOURCE = [
  OP_IMPORT,
  "export const a = op<{ errors: First }>('a')(async (c) => {",
  '  return c.fail(new First({ id }));',
  '});',
  '',
].join('\n');

const SECOND_SOURCE = [
  OP_IMPORT,
  "export const b = op<{ errors: Second }>('b')(async (c) => {",
  '  return c.fail(new Second({ id }));',
  '});',
  '',
].join('\n');

async function expectCompiledEdit(dir: string, file: string, text: string): Promise<void> {
  const texts = await generate(dir);
  expect([...texts.keys()]).toStrictEqual([file]);
  expect(texts.get(file)).toBe(text);
  await writeTree(dir, { [file]: text });
  expect(diagnosticsOf(dir, file)).toStrictEqual([]);
}

describe(
  'check --fix missing named error generator shapes',
  () => {
    it('[NE-10] a field type that the top of the file cannot name becomes unknown', async () => {
      const dir = await coreProject({ 'src/shapes.ts': NE10_SOURCE });
      await expectCompiledEdit(dir, 'src/shapes.ts', NE10_TEXT);
    });

    it('[NE-11] a field typed by a type parameter becomes unknown', async () => {
      const dir = await coreProject({ 'src/find.ts': NE11_SOURCE });
      await expectCompiledEdit(dir, 'src/find.ts', NE11_TEXT);
    });

    it('[NE-12] [regression] a tsx file, crlf line ends and a file outside include get the class', async () => {
      expect(JSON.parse(OUTSIDE_CONFIG)).toMatchObject({ include: ['lib'] });
      const tsx = await coreProject({ 'src/view.tsx': TSX_SOURCE });
      await expectCompiledEdit(tsx, 'src/view.tsx', TSX_TEXT);
      const crlf = await coreProject({ 'src/find.ts': CRLF_SOURCE });
      await expectCompiledEdit(crlf, 'src/find.ts', CRLF_TEXT);
      const outside = await coreProject({
        'tsconfig.json': OUTSIDE_CONFIG,
        'lib/main.ts': OUTSIDE_MAIN,
        'src/find.ts': FIND_SOURCE,
      });
      await expectCompiledEdit(outside, 'src/find.ts', NE01_TEXT);
    });

    it('[NE-13] a staged text from an earlier generator is what gets typed', async () => {
      const dir = await coreProject({ 'src/find.ts': FIND_SOURCE });
      const stage: FixGenerator = {
        id: 'stage',
        generate: async ({ read }: FixContext): Promise<readonly FileEdit[]> => {
          const text = await read('src/find.ts');
          if (text === undefined) return [];
          return [{ file: 'src/find.ts', text: text.replace("'user-1'", '42') }];
        },
      };
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietPorts, {
          generators: [stage, missingNamedErrorGenerator],
        }),
      );
      expect(outcome.lines[0]).toBe('fixed: src/find.ts (stage, missing-named-error)');
      expect(await readFileText(dir, 'src/find.ts')).toContain('<{ id: number }>');
    });

    it('[NE-14] a project without a tsconfig or without core gets no edit and throws nothing', async () => {
      const noConfig = await coreProject({ 'src/find.ts': FIND_SOURCE });
      await rm(join(noConfig, 'tsconfig.json'));
      expect(await generate(noConfig)).toStrictEqual(new Map());
      const noCore = await coreProject({ 'src/find.ts': FIND_SOURCE });
      await rm(join(noCore, 'node_modules', '@better-effect', 'core'), {
        recursive: true,
        force: true,
      });
      expect(await generate(noCore)).toStrictEqual(new Map());
    });

    it('[NE-15] the default registry fixes the file once and a second run fixes nothing', async () => {
      const dir = await coreProject({ 'src/find.ts': FIND_SOURCE });
      const first = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietPorts),
      );
      expect(first.lines[0]).toBe('fixed: src/find.ts (missing-named-error)');
      expect(await readFileText(dir, 'src/find.ts')).toBe(NE01_TEXT);
      const second = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietPorts),
      );
      expect(second.lines[0]).toBe('check --fix: no mechanical fixes');
      expect(FIX_GENERATORS.at(-1)?.id).toBe('json-assertion');
      expect(FIX_GENERATORS.at(-2)?.id).toBe('empty-assertion');
      expect(FIX_GENERATORS.at(-3)?.id).toBe(MISSING_NAMED_ERROR_ID);
      expect(FIX_GENERATORS.slice(0, 2).map((generator) => generator.id)).toStrictEqual([
        'require-await',
        'airlock',
      ]);
    });

    it('[NE-16] the scope keeps edits inside it, and an empty scope edits the whole project', async () => {
      const files = { 'src/a.ts': FIRST_SOURCE, 'src/b.ts': SECOND_SOURCE };
      const scoped = await coreProject(files);
      expect([...(await generate(scoped, ['src/a.ts'])).keys()]).toStrictEqual(['src/a.ts']);
      const whole = await coreProject(files);
      expect([...(await generate(whole, [])).keys()].toSorted()).toStrictEqual([
        'src/a.ts',
        'src/b.ts',
      ]);
    });
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
