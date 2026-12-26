import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { repairLoop } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SOURCE = [
  "import { Effect } from 'effect';",
  "import type { Op } from '@better-effect/core';",
  '',
  "export class Boom { readonly name = 'Boom'; }",
  "export class Gone { readonly name = 'Gone'; }",
  'declare const load: Op<string, Boom, { db: { get: number } }>;',
  'declare const save: (id: string) => Op<number, Gone, { store: { put: number } }>;',
  'declare const send: (id: number) => Op<number, Gone, { mail: { post: number } }>;',
  'export const ignored = Effect.flatMap(load, (x) => Effect.ignore(save(x)));',
  'export const nested = Effect.flatMap(load, (x) => Effect.flatMap(save(x), (y) => Effect.ignore(send(y))));',
  'export const died = Effect.flatMap(load, (x) => Effect.orDie(save(x)));',
  'export const constant = Effect.flatMap(load, (x) => Effect.as(Effect.ignore(save(x)), 1));',
  'export const emptied = Effect.andThen(load, (x) => Effect.asVoid(save(x)));',
  'export const caught = Effect.catchAll(load, (e) => Effect.ignore(save(e.name)));',
  'export const retried = Effect.flatMap(load, (x) => Effect.catchAll(save(x), (e) => send(e.name.length)));',
  "export const recovered = Effect.flatMap(load, (x) => Effect.catchTag(save(x), 'Gone', () => Effect.succeed(0)));",
  'export const chained = Effect.flatMap(Effect.catchAll(load, (e) => send(e.name.length)), (x) => save(String(x)));',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Gone, caught, chained, constant, died, emptied, ignored, nested, recovered, retried } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Db = { db: { get: number } };',
  'type Store = { store: { put: number } };',
  'type Mail = { mail: { post: number } };',
  'export const e1: Same<ErrorOf<typeof ignored>, Boom> = true;',
  'export const d1: Same<Deps<typeof ignored>, Db & Store> = true;',
  'export const e2: Same<ErrorOf<typeof nested>, Boom | Gone> = true;',
  'export const d2: Same<Deps<typeof nested>, Db & Store & Mail> = true;',
  'export const e3: Same<ErrorOf<typeof died>, Boom> = true;',
  'export const d3: Same<Deps<typeof died>, Db & Store> = true;',
  'export const e4: Same<ErrorOf<typeof constant>, Boom> = true;',
  'export const d4: Same<Deps<typeof constant>, Db & Store> = true;',
  'export const e5: Same<ErrorOf<typeof emptied>, Boom | Gone> = true;',
  'export const d5: Same<Deps<typeof emptied>, Db & Store> = true;',
  'export const e6: Same<ErrorOf<typeof caught>, never> = true;',
  'export const d6: Same<Deps<typeof caught>, Db & Store> = true;',
  'export const e7: Same<ErrorOf<typeof retried>, Boom | Gone> = true;',
  'export const d7: Same<Deps<typeof retried>, Db & Store & Mail> = true;',
  'export const e8: Same<ErrorOf<typeof recovered>, Boom> = true;',
  'export const d8: Same<Deps<typeof recovered>, Db & Store> = true;',
  'export const e9: Same<ErrorOf<typeof chained>, Gone> = true;',
  'export const d9: Same<Deps<typeof chained>, Db & Store & Mail> = true;',
  '',
];

describe('codemod over a combinator returned from an Effect callback', () => {
  it(
    '[CBT-01] the output states the exact errors and deps and type-checks before any repair',
    async () => {
      const dir = await makeProject({
        'src/a.ts': SOURCE.join('\n'),
        'src/check.ts': CHECK.join('\n'),
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
      const one = await valueOfOp(runCodemod(options, realPorts));
      expect(one.errors).toStrictEqual([]);
      const first = await readFileText(dir, 'src/a.ts');
      const checked = await realPorts.exec.run(
        process.execPath,
        [tscPath, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      expect(checked.stdout + checked.stderr).toBe('');
      expect(first).not.toContain('Effect.');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CBT-02] the repair stage has nothing to add',
    async () => {
      const dir = await makeProject({
        'src/a.ts': SOURCE.join('\n'),
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
      await valueOfOp(runCodemod(options, realPorts));
      const first = await readFileText(dir, 'src/a.ts');
      const repaired = await valueOfOp(repairLoop(await projectInfo(dir), realPorts));
      expect(repaired.exitCode).toBe(0);
      expect(repaired.changedFiles).toStrictEqual([]);
      expect(await readFileText(dir, 'src/a.ts')).toBe(first);
      expect(first).not.toContain('Effect.');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
