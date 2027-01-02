import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FILE = 'src/shape.ts';
const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const ZOD = dirname(
  createRequire(join(PACKAGES_DIR, 'schema', 'package.json')).resolve('zod/package.json'),
);
const lines = (...rows: readonly string[]): string => rows.join('\n');

const HEAD = "import { Schema } from 'effect';";
const TYPE = 'export type Shape = typeof Shape.Type;';
const MEMBERS = lines(
  "const Circle = Schema.TaggedStruct('Circle', { radius: Schema.String });",
  "const Square = Schema.TaggedStruct('Square', { side: Schema.String });",
);
const KIND_MEMBERS = lines(
  "const Circle = z.object({ kind: z.literal('Circle'), radius: z.string() });",
  "const Square = z.object({ kind: z.literal('Square'), side: z.string() });",
  "const Shape = z.discriminatedUnion('kind', [Circle, Square]);",
);
const USE = lines(
  "import type { Shape } from './shape.ts';",
  "export const circle: Shape = { kind: 'Circle', radius: '1' };",
  '',
);

async function codemod(dir: string): Promise<string> {
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return readFileText(dir, FILE);
}

async function projectOf(source: string): Promise<string> {
  const dir = await makeProject({
    [FILE]: source,
    'src/use.ts': USE,
    'package.json': '{"type":"module"}',
  });
  await mkdir(join(dir, 'node_modules'), { recursive: true });
  await symlink(ZOD, join(dir, 'node_modules', 'zod'));
  return dir;
}

const CASES: readonly (readonly [name: string, source: string, expected: string])[] = [
  [
    '[TSC-01] a union of tagged structs',
    lines(HEAD, MEMBERS, 'const Shape = Schema.Union([Circle, Square]);', TYPE, ''),
    KIND_MEMBERS,
  ],
  [
    '[TSC-02] a union piped into toTaggedUnion',
    lines(
      HEAD,
      MEMBERS,
      "const Shape = Schema.Union([Circle, Square]).pipe(Schema.toTaggedUnion('_tag'));",
      TYPE,
      '',
    ),
    KIND_MEMBERS,
  ],
  [
    '[TSC-03] a TaggedUnion',
    lines(
      HEAD,
      "const Shape = Schema.TaggedUnion({ Circle: { radius: Schema.String }, 'big-dot': {} });",
      TYPE,
      '',
    ),
    "const Shape = z.discriminatedUnion('kind', [z.object({ kind: z.literal('Circle'), radius: z.string() }), z.object({ kind: z.literal('big-dot') })]);",
  ],
];

describe('full codemod over tagged schemas', () => {
  it.each(CASES)(
    '%s type-checks and is stable @DL-118',
    async (_name, source, expected) => {
      const dir = await projectOf(source);
      const first = await codemod(dir);
      expect(first).toContain(expected);
      expect(first).toContain("import { z } from 'zod/mini';");
      expect(first).toContain('export type Shape = z.infer<typeof Shape>;');
      expect(first).not.toContain("from 'effect'");
      const checked = await realPorts.exec.run(
        process.execPath,
        [TSC, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      expect(checked.stdout + checked.stderr).toBe('');
      expect(checked.code).toBe(0);
      expect(await codemod(dir)).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[TSC-04] an exported tagged schema keeps its file as it was @DL-56',
    async () => {
      const source = lines(
        HEAD,
        'export const Shape = Schema.TaggedUnion({ Circle: { radius: Schema.String }, Dot: {} });',
        TYPE,
        '',
      );
      expect(await codemod(await projectOf(source))).toBe(source);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
