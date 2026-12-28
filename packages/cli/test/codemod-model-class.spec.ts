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

const FILE = 'src/model.ts';
const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const ZOD = dirname(
  createRequire(join(PACKAGES_DIR, 'schema', 'package.json')).resolve('zod/package.json'),
);
const lines = (...rows: readonly string[]): string => rows.join('\n');
const HEAD = lines(
  "import { Schema } from 'effect';",
  "import { Model } from 'effect/unstable/schema';",
  '',
);
const USER =
  "export class User extends Model.Class<User>('User')({ id: Schema.String, nick: Schema.optionalKey(Schema.String) }) {}";
const ROW = 'export interface Row extends User { label: string }';
const USE = lines(
  "import { User, UserInsert, UserJson, UserUpdate } from './model.ts';",
  "import type { Row } from './model.ts';",
  "export const row: Row = { id: '1', label: 'a' };",
  'export const schemas: readonly unknown[] = [User, UserInsert, UserJson, UserUpdate];',
  '',
);
const MIGRATED = lines(
  "import { z } from 'zod/mini';",
  '',
  'export const User = z.object({ id: z.string(), nick: z.optional(z.string()) });',
  'export type User = z.infer<typeof User>;',
  'export const UserInsert = User;',
  'export const UserUpdate = User;',
  'export const UserJson = User;',
  ROW,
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

describe('full codemod over Model.Class', () => {
  it(
    '[MCC-01] [regression] a plain model type-checks as four schemas and is stable @DL-134',
    async () => {
      const dir = await projectOf(lines(HEAD, USER, ROW, ''));
      const first = await codemod(dir);
      expect(first).toBe(MIGRATED);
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
    '[MCC-02] [regression] a model that the file creates keeps its file as it was @DL-134',
    async () => {
      const source = lines(HEAD, USER, "export const user = new User({ id: 'a' });", '');
      expect(await codemod(await projectOf(source))).toBe(source);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
