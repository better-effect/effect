import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SOURCE = [
  "import { Cause, Clock, Effect } from 'effect';",
  "import { op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export interface Conn {',
  '  close(): void;',
  '  id: number;',
  '}',
  'declare const open: Op<Conn, never, {}>;',
  'declare const poll: Op<void, never, {}>;',
  'declare const write: Op<number, Boom, {}>;',
  'declare function describe(x: unknown): number;',
  '',
  'export const outer = Effect.gen(function* () {',
  '  const startedAt = yield* Clock.currentTimeMillis;',
  '  const inner = Effect.gen(function* () {',
  '    const now = yield* Clock.currentTimeMillis;',
  '    const conn = yield* Effect.acquireRelease(open, (c) => Effect.sync(() => c.close()));',
  '    yield* poll;',
  '    return yield* Effect.catchCause(write, (cause) =>',
  '      Effect.succeed(describe(Cause.squash(cause)) + now + conn.id),',
  '    );',
  '  });',
  '  const total = yield* inner;',
  '  return total - startedAt;',
  '});',
  '',
  "export const aliased = op<{ errors: Boom }>('aliased')(async ({ use: step, fail: stop }) => {",
  '  const conn = await step(Effect.acquireRelease(open, (c) => Effect.sync(() => c.close())));',
  '  return await step(',
  '    Effect.catchCause(write, (cause) => {',
  '      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
  '      const error = Cause.squash(cause);',
  '      return Effect.fail(new Boom());',
  '    }),',
  '  );',
  '});',
  '',
].join('\n');

interface Migrated {
  readonly errors: readonly unknown[];
  readonly first: string;
  readonly second: string;
  readonly tsc: string;
}

async function tscOf(dir: string): Promise<string> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return checked.stdout + checked.stderr;
}

async function migrate(): Promise<Migrated> {
  const dir = await makeProject({ 'src/a.ts': SOURCE, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const run = await promiseOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/a.ts');
  const tsc = await tscOf(dir);
  await promiseOfOp(runCodemod(options, realPorts));
  return { errors: run.errors, first, second: await readFileText(dir, 'src/a.ts'), tsc };
}

let pending: Promise<Migrated> | undefined;
async function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

function exportText(text: string, name: string): string {
  const from = text.indexOf(`export const ${name} =`);
  const next = text.indexOf('\nexport ', from + 1);
  return text.slice(from, next < 0 ? text.length : next);
}

describe('codemod over ops whose context members are renamed or aliased', () => {
  it(
    "[T-1402] the nested op's rewrites are written through its renamed members (valid)",
    async () => {
      const { errors, first } = await migrated();
      expect(errors).toStrictEqual([]);
      expect(first).not.toContain('Effect.catchCause');
      expect(first).not.toContain('Effect.acquireRelease');
      const outer = exportText(first, 'outer');
      expect(outer).toContain('{ use: use2,');
      expect(outer).toContain('await use2(resource(open,');
      expect(outer).toContain('await use2(settle(write))');
      const aliased = exportText(first, 'aliased');
      expect(aliased).toContain('await step(resource(open,');
      expect(aliased).toContain('await step(settle(write))');
      expect(aliased).toContain('return stop(new Boom())');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1402] a second run changes nothing (idempotent)', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it('[T-1402] the migrated file type-checks (valid)', async () => {
    expect((await migrated()).tsc).toBe('');
  });

  it("[T-1402] no rewrite wrote the outer op's use into the nested op or the aliased op (exceptional)", async () => {
    const { first } = await migrated();
    const outer = exportText(first, 'outer');
    expect(outer).toContain('async ({ use, now }) =>');
    expect(outer).toContain('await use(inner)');
    expect(outer.slice(outer.indexOf('const inner'), outer.indexOf('const total'))).not.toMatch(
      /\buse\(/,
    );
    expect(exportText(first, 'aliased')).not.toMatch(/\buse\(/);
  });
});
