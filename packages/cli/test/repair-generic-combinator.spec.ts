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
import { lineOf, remainingSites, siteAt } from './support/use-diagnostics.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const SHARED = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export interface Log {',
  '  info(message: string): void;',
  '}',
  'export const deliver = (target: string) =>',
  "  op<{ errors: Boom; deps: { db: Db } }>('deliver')(async ({ deps }) => deps.db.query(target));",
  'export const audit = (target: string) =>',
  "  op<{ errors: Boom; deps: { db: Db; log: Log } }>('audit')(async ({ deps }) =>",
  '    deps.db.query(target),',
  '  );',
];

const VALID = [
  "import { all, op, provide, recover } from '@better-effect/core';",
  ...SHARED,
  'declare const db: Db;',
  'export const fanOut = (targets: readonly string[]) =>',
  "  op('fan_out')(async ({ use }) =>",
  "    use(all(targets.map((target) => deliver(target)), { concurrency: 'unbounded' })),",
  '  );',
  'export const routed = (target: string) =>',
  "  op('routed')(async ({ use }) => use(recover(deliver(target), { Boom: () => 'fallback' })));",
  'export const provided = (target: string) =>',
  "  op('provided')(async ({ use }) => use(provide(audit(target), { db })));",
  '',
].join('\n');

const CONSUMER = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Db, Log, fanOut, provided, routed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const fanOutErrors: Same<ErrorOf<R<typeof fanOut>>, Boom> = true;',
  'export const fanOutDeps: Same<Deps<R<typeof fanOut>>, { db: Db }> = true;',
  'export const routedErrors: Same<ErrorOf<R<typeof routed>>, never> = true;',
  'export const routedDeps: Same<Deps<R<typeof routed>>, { db: Db }> = true;',
  'export const providedErrors: Same<ErrorOf<R<typeof provided>>, Boom> = true;',
  'export const providedDeps: Same<Deps<R<typeof provided>>, { log: Log }> = true;',
  '',
].join('\n');

const INVALID = [
  "import { all, mapError, op, provide } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  ...SHARED,
  'export class Bang {',
  "  readonly name = 'Bang';",
  '}',
  'interface Client {',
  '  load(): Op<string, Boom, { db: Db }>;',
  '}',
  'declare function makeDb(): { db: Db };',
  'export const unknownKeys = (target: string) =>',
  "  op('unknown_keys')(async ({ use }) => use(provide(audit(target), makeDb())));",
  'export const renamed = (target: string) =>',
  "  op('renamed')(async ({ use }) => use(mapError(deliver(target), () => new Bang())));",
  'export const viaClients = (clients: readonly Client[]) =>',
  "  op('via_clients')(async ({ use }) => use(all(clients.map((client) => client.load()))));",
  '',
].join('\n');

const EXCEPTIONAL = [
  "import { op, recover as rescue } from '@better-effect/core';",
  ...SHARED,
  "const all = (targets: readonly string[]) => deliver(targets.join(','));",
  'export const joined = (targets: readonly string[]) =>',
  "  op('joined')(async ({ use }) => use(all(targets)));",
  'export const rescued = (target: string) =>',
  "  op('rescued')(async ({ use }) => use(rescue(deliver(target), { Boom: () => 'fallback' })));",
  '',
].join('\n');

const FILE = 'src/a.ts';
const siteOf = (source: string, needle: string): string => siteAt(FILE, lineOf(source, needle));

const DELIVER_QUERY =
  'Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>';
const PROVIDE_QUERY =
  "Op<unknown, ErrorOf<ReturnType<typeof audit>>, Omit<Deps<ReturnType<typeof audit>>, 'db'>>";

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
const invalid = once({ 'src/a.ts': INVALID });
const exceptional = once({ 'src/a.ts': EXCEPTIONAL });

function coreTypeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '@better-effect\/core';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.toSorted();
}

describe('repair of a generic core combinator in use(...)', () => {
  it(
    '[T-1371] a mapped all gets the query of the mapped op',
    async () => {
      const { text } = await valid();
      expect(text).toContain(
        `op<{ errors: ErrorOf<${DELIVER_QUERY}>; deps: Deps<${DELIVER_QUERY}> }>('fan_out')`,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1371] recover gets the deps of the recovered op', async () => {
    const { text } = await valid();
    expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('routed')");
  });

  it('[T-1371] provide with an object literal gets the remaining deps', async () => {
    const { text } = await valid();
    expect(text).toContain(
      `op<{ errors: ErrorOf<${PROVIDE_QUERY}>; deps: Deps<${PROVIDE_QUERY}> }>('provided')`,
    );
  });

  it('[T-1371] the valid project ends clean with the needed type imports', async () => {
    const { result, text } = await valid();
    expect(result.remaining).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
    expect(text).not.toContain('typeof all');
    expect(text).not.toContain('typeof recover');
    expect(text).not.toContain('typeof provide');
    expect(coreTypeImports(text)).toStrictEqual(['Deps', 'ErrorOf', 'Op']);
  });

  it(
    '[T-1371] a second repair changes nothing',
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
    '[T-1371] provide with deps the syntax cannot list adds no deps entry (invalid)',
    async () => {
      const { result, text } = await invalid();
      expect(text).toContain("op<{ errors: Boom }>('unknown_keys')");
      expect(text).not.toContain('typeof provide');
      expect(remainingSites(result)).toContain(siteOf(INVALID, "op('unknown_keys')"));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1371] a combinator whose result the syntax cannot state adds no deps entry (invalid)', async () => {
    const { result, text } = await invalid();
    expect(text).toContain("op<{ errors: Bang }>('renamed')");
    expect(text).not.toContain('typeof mapError');
    expect(remainingSites(result)).toStrictEqual([
      siteOf(INVALID, "op('unknown_keys')"),
      siteOf(INVALID, "op('renamed')"),
      siteOf(INVALID, "op('via_clients')"),
    ]);
    expect(result.exitCode).toBe(3);
  });

  it('[T-1371] a mapped op read from the callback parameter is not named at the spec (exceptional)', async () => {
    const { text } = await invalid();
    expect(text).toContain("op<{ errors: Boom }>('via_clients')");
    expect(text).not.toContain('typeof client');
    expect(text).not.toContain('typeof all');
  });

  it(
    '[T-1371] a user function named all is an ordinary call (exceptional)',
    async () => {
      const { result, text } = await exceptional();
      expect(text).toContain(
        "op<{ errors: ErrorOf<ReturnType<typeof all>>; deps: Deps<ReturnType<typeof all>> }>('joined')",
      );
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1371] an aliased core import is still the core combinator (exceptional)', async () => {
    const { text } = await exceptional();
    expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('rescued')");
    expect(text).not.toContain('typeof rescue');
  });
});
