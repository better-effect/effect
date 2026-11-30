/*
Feature: the multi-pass codemod is stable when an op's context members were renamed or aliased (T-1402)
  As the migration CLI
  I want rules that write `use(...)` into an existing op body to read the member's local name
  So that a nested op whose context migrate-gen renamed to `use2` (T-1391) still gets its catchCause, resource and fork rewrites, and the result type-checks

  Background:
    Given a real project with the workspace packages linked
    And one source file with an outer generator and a nested generator that both read the clock; the nested one acquires a resource, runs an op and returns a catchCause recovery
    And in the same file an already migrated op whose context is destructured under aliases (`{ use: step, fail: stop }`) and that still holds an `Effect.acquireRelease` and a returned `Effect.catchCause` that fails
    And the real lint plugin with every migrate rule

  @T-1402
  Scenario: the nested op's rewrites are written through its renamed members (valid)
    When the codemod runs to a fixed point
    Then there is no error, the nested op reads its context as `use: use2`, no `Effect.catchCause` or `Effect.acquireRelease` is left, the nested body calls `use2(` for resource and settle, and the aliased op calls `step(` for resource and settle and `stop(` for its failure

  @T-1402
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1402
  Scenario: the migrated file type-checks (valid)
    Given the file after both runs
    When tsc checks the project
    Then it reports nothing

  @T-1402
  Scenario: the outer op's own members stay `use` and are not renamed by the nested rewrites (exceptional)
    Given the same file
    When the codemod runs
    Then the outer body still calls `use(` for its own statements, no rewrite wrote `use(` into the nested body or into the aliased op

Unit tests are generated from this BDD description.
*/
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
} from './support/project.ts';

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
  const run = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  const tsc = await tscOf(dir);
  await runCodemod(options, realPorts);
  return { errors: run.errors, first, second: await readFileText(dir, 'src/a.ts'), tsc };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

/** Text of the exported op `name`: from its declaration to the next top-level export (or the end). */
function exportText(text: string, name: string): string {
  const from = text.indexOf(`export const ${name} =`);
  const next = text.indexOf('\nexport ', from + 1);
  return text.slice(from, next < 0 ? text.length : next);
}

describe('codemod over ops whose context members are renamed or aliased', () => {
  it("[T-1402] the nested op's rewrites are written through its renamed members (valid)", async () => {
    const { errors, first } = await migrated();
    expect(errors).toEqual([]);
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
  });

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
