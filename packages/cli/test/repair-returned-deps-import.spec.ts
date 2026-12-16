import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop } from '../src/repair.ts';
import type { RepairResult } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { remainingSites } from './support/use-diagnostics.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const SHARED = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Missing {',
  "  readonly name = 'Missing';",
  '}',
  'export class Other {',
  "  readonly name = 'Other';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export interface Log {',
  '  info(message: string): void;',
  '}',
  'export const deliver = (target: string) =>',
  "  op<{ errors: Boom | Missing; deps: { db: Db } }>('deliver')(async ({ deps }) =>",
  '    deps.db.query(target),',
  '  );',
  "export const onBoom = (_error: Boom) => 'boom';",
  "export const onMissing = (_error: Missing) => 'fallback';",
];

const HANDLED_SITES = [
  'export const routed = (target: string) =>',
  "  op('routed')(async ({ use }) =>",
  '    use(recover(deliver(target), { Boom: onBoom, Missing: onMissing })),',
  '  );',
  'export const partial = (target: string) =>',
  "  op('partial')(async ({ use }) => use(recover(deliver(target), { Boom: onBoom })));",
];

const VALID = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  ...HANDLED_SITES,
  '',
].join('\n');

const CONSUMER = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Db, Missing, partial, routed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const routedErrors: Same<ErrorOf<R<typeof routed>>, never> = true;',
  'export const routedDeps: Same<Deps<R<typeof routed>>, { db: Db }> = true;',
  'export const partialErrors: Same<ErrorOf<R<typeof partial>>, Missing> = true;',
  'export const partialDeps: Same<Deps<R<typeof partial>>, { db: Db }> = true;',
  '',
].join('\n');

const PREIMPORTED = [
  "import { op, recover } from '@better-effect/core';",
  "import type { Deps } from '@better-effect/core';",
  ...SHARED,
  ...HANDLED_SITES,
  '',
].join('\n');

const INLINE = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  'export const mixed = (target: string) =>',
  "  op('mixed')(async ({ use }) =>",
  "    use(recover(deliver(target), { Boom: onBoom, Missing: () => 'fallback' })),",
  '  );',
  '',
].join('\n');

const EXCEPTIONAL = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  'const TimeoutLimitError = (target: string) => deliver(target);',
  'export const timed = (target: string) =>',
  "  op('timed')(async ({ use }) => use(recover(TimeoutLimitError(target), { Boom: onBoom })));",
  '',
].join('\n');

interface Repaired {
  readonly dir: string;
  readonly result: RepairResult;
  readonly text: string;
}

async function repair(files: Readonly<Record<string, string>>): Promise<Repaired> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const result = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
  return { dir, result, text: await readFileText(dir, 'src/a.ts') };
}

function once(files: Readonly<Record<string, string>>): () => Promise<Repaired> {
  let pending: Promise<Repaired> | undefined;
  return async () => {
    pending ??= repair(files);
    return pending;
  };
}

const valid = once({ 'src/a.ts': VALID, 'src/check.ts': CONSUMER });
const preimported = once({ 'src/a.ts': PREIMPORTED });
const inline = once({ 'src/a.ts': INLINE });
const exceptional = once({ 'src/a.ts': EXCEPTIONAL });

function typeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '[^']+';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.toSorted();
}

describe('repair imports the core type names a written op spec uses', () => {
  it(
    '[T-1388] a recover with named handlers gets its entries and imports no Returned name',
    async () => {
      const { result, text } = await valid();
      expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('routed')");
      expect(text).toContain(
        "op<{ errors: Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' }>; deps: Deps<ReturnType<typeof deliver>> }>('partial')",
      );
      expect(text).not.toContain('Returned');
      expect(typeImports(text)).toStrictEqual(['Deps', 'ErrorOf']);
      expect(remainingSites(result)).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1388] [regression] TypeScript built-ins the spec uses are never imported', async () => {
    const { text } = await valid();
    expect(text).toContain('Exclude<');
    expect(text).toContain('ReturnType<');
    expect(typeImports(text)).not.toContain('Exclude');
    expect(typeImports(text)).not.toContain('ReturnType');
  });

  it(
    '[T-1388] [regression] a second repair changes nothing',
    async () => {
      const { dir, text } = await valid();
      const again = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
      expect(again.rounds).toBe(0);
      expect(again.changedFiles).toStrictEqual([]);
      expect(again.exitCode).toBe(0);
      expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] a core type the file already imports is not imported again',
    async () => {
      const { result, text } = await preimported();
      expect(text).toContain('Deps<ReturnType<typeof deliver>>');
      expect(text).not.toContain('Returned');
      expect(typeImports(text)).toStrictEqual(['Deps', 'ErrorOf']);
      expect(text).toContain("import type { Deps } from '@better-effect/core';");
      expect(remainingSites(result)).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] [regression] an inline-arrow handler is not read and the spec names no handler',
    async () => {
      const { result, text } = await inline();
      expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('mixed')");
      expect(text).not.toContain('Returned');
      expect(typeImports(text)).toStrictEqual(['Deps']);
      expect(remainingSites(result)).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] a local value named like a core type, read only through typeof, is not imported (exceptional)',
    async () => {
      const { result, text } = await exceptional();
      expect(text).toContain('ReturnType<typeof TimeoutLimitError>');
      expect(text).not.toContain('Returned');
      expect(typeImports(text)).toStrictEqual(['Deps', 'ErrorOf']);
      expect(result.remaining.map((diagnostic) => diagnostic.message).join('\n')).not.toContain(
        'Import declaration conflicts',
      );
      expect(remainingSites(result)).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
