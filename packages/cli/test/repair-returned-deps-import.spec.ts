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
  'export const onBoom = (_error: Boom) =>',
  "  op<{ errors: Other; deps: { log: Log } }>('on_boom')(async ({ deps }) => deps.log.info('boom'));",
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
  "import type { Db, Log, Missing, Other, partial, routed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const routedErrors: Same<ErrorOf<R<typeof routed>>, Other> = true;',
  'export const routedDeps: Same<Deps<R<typeof routed>>, { db: Db } & { log: Log }> = true;',
  'export const partialErrors: Same<ErrorOf<R<typeof partial>>, Missing | Other> = true;',
  'export const partialDeps: Same<Deps<R<typeof partial>>, { db: Db } & { log: Log }> = true;',
  '',
].join('\n');

const PREIMPORTED = [
  "import { op, recover } from '@better-effect/core';",
  "import type { ReturnedDeps } from '@better-effect/core';",
  ...SHARED,
  ...HANDLED_SITES,
  '',
].join('\n');

const INVALID = [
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
  "const TimeoutLimitError = (_error: Boom) => 'late';",
  'export const timed = (target: string) =>',
  "  op('timed')(async ({ use }) => use(recover(deliver(target), { Boom: TimeoutLimitError })));",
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
  const result = await repairLoop(await projectInfo(dir), realPorts);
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
const invalid = once({ 'src/a.ts': INVALID });
const exceptional = once({ 'src/a.ts': EXCEPTIONAL });

function typeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '[^']+';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.sort();
}

function remainingMessages(result: RepairResult): readonly string[] {
  return result.remaining
    .map((diagnostic) => /"(use: [^"]+)"/.exec(diagnostic.message)?.[1] ?? diagnostic.message)
    .sort();
}

describe('repair imports the core type names a written op spec uses', () => {
  it(
    '[T-1388] a recover with named handlers gets its entries and the ReturnedDeps import',
    async () => {
      const { result, text } = await valid();
      expect(text).toContain(
        "op<{ errors: Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' | 'Missing' }> | ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof onMissing>>; deps: Deps<ReturnType<typeof deliver>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof onMissing>> }>('routed')",
      );
      expect(text).toContain(
        "op<{ errors: Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' }> | ErrorOf<ReturnType<typeof onBoom>>; deps: Deps<ReturnType<typeof deliver>> & ReturnedDeps<ReturnType<typeof onBoom>> }>('partial')",
      );
      expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
      expect(remainingMessages(result)).toEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1388] TypeScript built-ins the spec uses are never imported', async () => {
    const { text } = await valid();
    expect(text).toContain('Exclude<');
    expect(text).toContain('ReturnType<');
    expect(typeImports(text)).not.toContain('Exclude');
    expect(typeImports(text)).not.toContain('ReturnType');
  });

  it(
    '[T-1388] a second repair changes nothing',
    async () => {
      const { dir, text } = await valid();
      const again = await repairLoop(await projectInfo(dir), realPorts);
      expect(again.rounds).toBe(0);
      expect(again.changedFiles).toEqual([]);
      expect(again.exitCode).toBe(0);
      expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] a core type the file already imports is not imported again',
    async () => {
      const { result, text } = await preimported();
      expect(text).toContain('ReturnedDeps<ReturnType<typeof onBoom>>');
      expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
      expect(text).toContain("import type { ReturnedDeps } from '@better-effect/core';");
      expect(remainingMessages(result)).toEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] an inline-arrow handler keeps the fallback and imports no ReturnedDeps (invalid)',
    async () => {
      const { result, text } = await invalid();
      expect(text).toContain(
        "op<{ errors: Other; deps: Deps<ReturnType<typeof deliver>> }>('mixed')",
      );
      expect(text).not.toContain('ReturnedDeps');
      expect(typeImports(text)).toEqual(['Deps']);
      expect(remainingMessages(result)).toEqual(['use: dep not declared: log']);
      expect(result.exitCode).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1388] a local value named like a core type, read only through typeof, is not imported (exceptional)',
    async () => {
      const { result, text } = await exceptional();
      expect(text).toContain('ReturnedDeps<ReturnType<typeof TimeoutLimitError>>');
      expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
      expect(remainingMessages(result).join('\n')).not.toContain('Import declaration conflicts');
      expect(remainingMessages(result)).toEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
