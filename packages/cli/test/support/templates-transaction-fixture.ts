import { ok as assert } from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sqlTemplate } from '../../src/templates/sql.ts';
import { transactionTemplate } from '../../src/templates/transaction.ts';
import { FAKES } from './templates-transaction-fakes.ts';
import { KIT } from './templates-transaction-kit.ts';
import type { TransactionLibrary } from '../../src/templates/transaction.ts';
import { linkWorkspace, makeProject, PACKAGES_DIR, readFileText, realPorts } from './project.ts';
import { PACKAGES_STYLE, tscPath } from './templates-sql-cases.ts';
import { PROBE } from './templates-transaction-probe.ts';

export const LIBRARIES: readonly TransactionLibrary[] = ['kysely', 'drizzle'];
export const PAGE = 'docs/migration/sql-transaction-airlocks.md';
export const GUIDE = 'docs/migration/effect-to-better-effect.md';

export const textOf = (library: TransactionLibrary): string =>
  transactionTemplate(library).text(PACKAGES_STYLE);

export const repositoryText = async (path: string): Promise<string> =>
  await readFile(join(dirname(PACKAGES_DIR), path), 'utf8');

const OXFMT_CLI = join(PACKAGES_DIR, '..', 'node_modules', 'oxfmt', 'bin', 'oxfmt');

export async function pageTextOf(library: TransactionLibrary): Promise<string> {
  const dir = await makeProject({
    '.oxfmtrc.json': await repositoryText('.oxfmtrc.json'),
    'page.md': `\`\`\`ts\n${textOf(library)}\`\`\`\n`,
  });
  const formatted = await realPorts.exec.run(process.execPath, [OXFMT_CLI, 'page.md'], dir);
  assert(formatted.code === 0, `oxfmt failed: ${formatted.stderr}`);
  const fence = /^```ts\n([\s\S]*?)^```$/mu.exec(await readFileText(dir, 'page.md'))?.[1];
  assert(fence !== undefined, 'the formatted page has no ts fence');
  return fence;
}

const TYPES = String.raw`
import { idempotent, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

interface Command {
  execute(): Promise<void>;
}
interface Controlled {
  commit(): Command;
  rollback(): Command;
  savepoint(name: string): Command;
  rollbackToSavepoint(name: string): Command;
  releaseSavepoint(name: string): Command;
}
interface Builder<Handle> {
  execute(): Promise<Handle & Controlled>;
}
interface KyselyShape<Handle> {
  readonly isTransaction: boolean;
  connection(): {
    execute<T>(
      work: (connection: { startTransaction(): Builder<Handle> }) => Promise<T>,
      options?: { readonly signal?: AbortSignal },
    ): Promise<T>;
  };
}
interface KyselyDb extends KyselyShape<KyselyDb> {
  readonly label: string;
}
interface DrizzleDb {
  readonly label: string;
  transaction<T>(work: (handle: DrizzleTx) => Promise<T>): Promise<T>;
}
interface DrizzleTx extends DrizzleDb {
  readonly isTransaction: true;
}
interface KyselyBare extends KyselyShape<KyselyBare> {}
interface KyselyWider extends KyselyBare {
  readonly extra: string;
}
interface DrizzleBare {
  transaction<T>(work: (handle: DrizzleBare) => Promise<T>): Promise<T>;
}
interface DrizzleWider extends DrizzleBare {
  readonly extra: string;
}

const kyselyBody = op<{ deps: { readonly db: KyselyDb; readonly tag: string } }>('kyselyBody')(
  async (ctx) => ctx.deps.tag,
);
const drizzleBody = op<{ deps: { readonly db: DrizzleDb; readonly tag: string } }>('drizzleBody')(
  async (ctx) => ctx.deps.tag,
);
export const fromKysely: Op<string, DatabaseFailure, { readonly db: KyselyDb; readonly tag: string }> =
  kysely(idempotent(kyselyBody));
export const fromDrizzle: Op<string, DatabaseFailure, { readonly db: DrizzleDb; readonly tag: string }> =
  drizzle(idempotent(drizzleBody));

const noDb = op<{ deps: { readonly tag: string } }>('noDb')(async (ctx) => ctx.deps.tag);
// @ts-expect-error a body with no db dep is refused
kysely(idempotent(noDb));
// @ts-expect-error a body with no db dep is refused
drizzle(idempotent(noDb));

const widerKysely = op<{ deps: { readonly db: KyselyWider } }>('widerKysely')(
  async (ctx) => ctx.deps.db.extra,
);
const widerDrizzle = op<{ deps: { readonly db: DrizzleWider } }>('widerDrizzle')(
  async (ctx) => ctx.deps.db.extra,
);
// @ts-expect-error the handle lacks a member of the db type
kysely(idempotent(widerKysely));
// @ts-expect-error the handle lacks a member of the db type
drizzle(idempotent(widerDrizzle));
`;

const SYNCHRONOUS = String.raw`
import { idempotent, op } from '@better-effect/core';
import { transaction } from '../airlocks/drizzle.ts';

interface SynchronousDb {
  transaction<T>(work: (handle: SynchronousDb) => T): T;
}

const body = op<{ deps: { readonly db: SynchronousDb } }>('body')(async () => 1);
export const refused = transaction(idempotent(body));
`;

const SYNCHRONOUS_TSCONFIG = JSON.stringify({
  extends: '../tsconfig.json',
  include: ['synchronous.ts'],
});

export interface Played {
  readonly log: readonly string[];
  readonly seen: readonly string[];
  readonly waits: readonly number[];
  readonly kind: string;
  readonly value?: string;
  readonly name?: string;
  readonly sameFailure: boolean;
  readonly sameDefect: boolean;
  readonly sameCause: boolean;
  readonly transient?: boolean;
  readonly callerDepsKept: boolean;
}

interface Checked {
  readonly code: number;
  readonly output: string;
}

interface Fixture {
  readonly tsc: Checked;
  readonly synchronous: Checked;
  readonly played: Readonly<Record<string, unknown>>;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPlayed = (value: unknown): value is Played =>
  isRecord(value) && Array.isArray(value['log']) && typeof value['kind'] === 'string';

const templates = (): Readonly<Record<string, string>> => ({
  'airlocks/kysely.ts': textOf('kysely'),
  'airlocks/drizzle.ts': textOf('drizzle'),
  'airlocks/sql-failures.ts': sqlTemplate('sql-failures').text(PACKAGES_STYLE),
  'airlocks/pg.ts': sqlTemplate('pg').text(PACKAGES_STYLE),
  'package.json': '{"type":"module"}',
});

export async function project(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...templates(), ...files });
  await linkWorkspace(dir, ['core']);
  return dir;
}

export async function typeCheck(dir: string, ...config: readonly string[]): Promise<Checked> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', ...config],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

export async function printed(
  dir: string,
  script: string,
): Promise<Readonly<Record<string, unknown>>> {
  const ran = await realPorts.exec.run(
    process.execPath,
    ['--conditions=@better-effect/source', script],
    dir,
  );
  assert(ran.code === 0, `${script} failed (${String(ran.code)}): ${ran.stderr}`);
  const value: unknown = JSON.parse(ran.stdout);
  assert(isRecord(value), `${script} printed no object`);
  return value;
}

async function ranProgram(program: string): Promise<Readonly<Record<string, unknown>>> {
  const dir = await project({ 'fakes.mjs': FAKES, 'kit.mjs': KIT, 'probe.mjs': program });
  return await printed(dir, 'probe.mjs');
}

export function scenariosOf(
  program: string,
): (id: string) => Promise<Readonly<Record<string, unknown>>> {
  let ran: Promise<Readonly<Record<string, unknown>>> | undefined;
  return async (id) => {
    ran ??= ranProgram(program);
    const found = (await ran)[id];
    assert(isRecord(found), `the probe has no ${id}`);
    return found;
  };
}

let cached: Promise<Fixture> | undefined;

export async function fixture(): Promise<Fixture> {
  cached ??= (async (): Promise<Fixture> => {
    const dir = await project({
      'types.ts': TYPES,
      'probe.ts': PROBE,
      'synchronous/synchronous.ts': SYNCHRONOUS,
      'synchronous/tsconfig.json': SYNCHRONOUS_TSCONFIG,
    });
    return {
      tsc: await typeCheck(dir, 'tsconfig.json'),
      synchronous: await typeCheck(dir, 'synchronous/tsconfig.json', '--pretty'),
      played: await printed(dir, 'probe.ts'),
    };
  })();
  return await cached;
}

export async function played(library: TransactionLibrary, scenario: string): Promise<Played> {
  const found = (await fixture()).played[`${library}:${scenario}`];
  assert(isPlayed(found), `the probe has no ${library}:${scenario}`);
  return found;
}

const EXAMPLE_HARNESS = String.raw`
import { run } from '@better-effect/core';
import { placeOrder } from './example.ts';

const lost = Object.assign(new Error('connection lost'), { code: '08006' });

async function attempt(found) {
  const log = [];
  const database = () => ({
    insertOrder: async () => {
      log.push('insert');
    },
    findOrder: async () => {
      log.push('find');
      return found;
    },
    isTransaction: false,
    connection: () => ({
      execute: async (work) => work({ startTransaction: () => builder }),
    }),
  });
  const builder = {
    execute: async () => {
      log.push('begin');
      return {
        ...database(),
        commit: () => ({
          execute: async () => {
            log.push('commit');
            throw lost;
          },
        }),
        rollback: () => ({
          execute: async () => {
            log.push('rollback');
          },
        }),
      };
    },
  };
  const result = await run(placeOrder, { db: database(), orderKey: 'order-1' });
  return {
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: result.kind === 'failure' ? result.error.name : undefined,
    sameCause: result.kind === 'failure' && result.error.cause === lost,
    begins: log.filter((entry) => entry === 'begin').length,
  };
}

process.stdout.write(JSON.stringify({ found: await attempt(true), missing: await attempt(false) }));
`;

const SAVEPOINT_HARNESS = String.raw`
import { run } from '@better-effect/core';
import { createWorld, kyselyFake } from './fakes.mjs';
import { signUp } from './example.ts';

const world = createWorld();
const result = await run(signUp, { db: kyselyFake(world) });
const count = (start) => world.log.filter((entry) => entry.startsWith(start)).length;
process.stdout.write(
  JSON.stringify({
    kind: result.kind,
    begins: count('begin'),
    commits: count('commit'),
    savepointRollbacks: count('rollback to '),
  }),
);
`;

async function runWith(
  example: string,
  harness: string,
): Promise<{
  readonly tsc: Checked;
  readonly runs: Readonly<Record<string, unknown>>;
}> {
  const flat = example.replaceAll("'../airlocks/", "'./airlocks/");
  const dir = await project({ 'example.ts': flat, 'harness.mjs': harness, 'fakes.mjs': FAKES });
  return { tsc: await typeCheck(dir, 'tsconfig.json'), runs: await printed(dir, 'harness.mjs') };
}

export const runExample = async (example: string): ReturnType<typeof runWith> =>
  await runWith(example, EXAMPLE_HARNESS);

export const runSavepointExample = async (example: string): ReturnType<typeof runWith> =>
  await runWith(example, SAVEPOINT_HARNESS);
