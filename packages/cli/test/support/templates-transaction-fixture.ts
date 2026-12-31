import { ok as assert } from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sqlTemplate } from '../../src/templates/sql.ts';
import { transactionTemplate } from '../../src/templates/transaction.ts';
import type { TransactionLibrary } from '../../src/templates/transaction.ts';
import { linkWorkspace, makeProject, PACKAGES_DIR, realPorts } from './project.ts';
import { PACKAGES_STYLE, tscPath } from './templates-sql-cases.ts';

export const LIBRARIES: readonly TransactionLibrary[] = ['kysely', 'drizzle'];
export const PAGE = 'docs/migration/sql-transaction-airlocks.md';
export const GUIDE = 'docs/migration/effect-to-better-effect.md';

export const textOf = (library: TransactionLibrary): string =>
  transactionTemplate(library).text(PACKAGES_STYLE);

export const repositoryText = async (path: string): Promise<string> =>
  await readFile(join(dirname(PACKAGES_DIR), path), 'utf8');

const TYPES = String.raw`
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

interface KyselyDb {
  readonly label: string;
  transaction(): { execute<T>(work: (handle: KyselyTx) => Promise<T>): Promise<T> };
}
interface KyselyTx extends KyselyDb {
  readonly isTransaction: true;
}
interface DrizzleDb {
  readonly label: string;
  transaction<T>(work: (handle: DrizzleTx) => Promise<T>): Promise<T>;
}
interface DrizzleTx extends DrizzleDb {
  readonly isTransaction: true;
}
interface KyselyBare {
  transaction(): { execute<T>(work: (handle: KyselyBare) => Promise<T>): Promise<T> };
}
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
  kysely(kyselyBody);
export const fromDrizzle: Op<string, DatabaseFailure, { readonly db: DrizzleDb; readonly tag: string }> =
  drizzle(drizzleBody);

const noDb = op<{ deps: { readonly tag: string } }>('noDb')(async (ctx) => ctx.deps.tag);
// @ts-expect-error a body with no db dep is refused
kysely(noDb);
// @ts-expect-error a body with no db dep is refused
drizzle(noDb);

const widerKysely = op<{ deps: { readonly db: KyselyWider } }>('widerKysely')(
  async (ctx) => ctx.deps.db.extra,
);
const widerDrizzle = op<{ deps: { readonly db: DrizzleWider } }>('widerDrizzle')(
  async (ctx) => ctx.deps.db.extra,
);
// @ts-expect-error the handle lacks a member of the db type
kysely(widerKysely);
// @ts-expect-error the handle lacks a member of the db type
drizzle(widerDrizzle);
`;

const SYNCHRONOUS = String.raw`
import { op } from '@better-effect/core';
import { transaction } from '../airlocks/drizzle.ts';

interface SynchronousDb {
  transaction<T>(work: (handle: SynchronousDb) => T): T;
}

const body = op<{ deps: { readonly db: SynchronousDb } }>('body')(async () => 1);
export const refused = transaction(body);
`;

const SYNCHRONOUS_TSCONFIG = JSON.stringify({
  extends: '../tsconfig.json',
  include: ['synchronous.ts'],
});

const PROBE = String.raw`
import { isTransient, NamedError, op, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

declare const process: { stdout: { write(text: string): void }; exit(code: number): never };

class Refused extends NamedError('Refused')<{ readonly message: string }> {}

interface Faults {
  readonly begin?: Error;
  readonly commit?: Error;
  readonly rollback?: Error;
  readonly onCommit?: () => void;
}

async function inTransaction<H, T>(
  log: string[],
  faults: Faults,
  handle: H,
  work: (handle: H) => Promise<T>,
): Promise<T> {
  log.push('begin');
  if (faults.begin !== undefined) throw faults.begin;
  let value: T;
  try {
    value = await work(handle);
  } catch (thrown) {
    log.push('rollback');
    throw faults.rollback ?? thrown;
  }
  log.push('commit');
  faults.onCommit?.();
  if (faults.commit !== undefined) throw faults.commit;
  return value;
}

interface KyselyDb {
  readonly label: string;
  transaction(): { execute<T>(work: (handle: KyselyDb) => Promise<T>): Promise<T> };
}
interface DrizzleDb {
  readonly label: string;
  transaction<T>(work: (handle: DrizzleDb) => Promise<T>): Promise<T>;
}

const kyselyDb = (log: string[], faults: Faults, label: string): KyselyDb => ({
  label,
  transaction: () => ({
    execute: <T>(work: (handle: KyselyDb) => Promise<T>): Promise<T> =>
      inTransaction(log, faults, kyselyDb(log, faults, 'tx'), work),
  }),
});
const drizzleDb = (log: string[], faults: Faults, label: string): DrizzleDb => ({
  label,
  transaction: <T>(work: (handle: DrizzleDb) => Promise<T>): Promise<T> =>
    inTransaction(log, faults, drizzleDb(log, faults, 'tx'), work),
});

interface Deps<Db> {
  readonly db: Db;
  readonly tag: string;
}

interface Setup {
  readonly log: string[];
  readonly controller: AbortController;
  readonly seen: string[];
}

type Act = (setup: Setup, fail: (error: Refused) => never, signal: AbortSignal) => Promise<string>;

interface Scenario {
  readonly faults?: (controller: AbortController) => Faults;
  readonly act?: Act;
  readonly abortedFirst?: boolean;
}

const reason = new Error('stop');
const refused = new Refused({ message: 'refused' });
const thrownByBody = new Error('boom');
const lost = Object.assign(new Error('connection lost'), { code: '08006' });
const conflict = Object.assign(new Error('could not serialize'), { code: '40001' });

const scenarios: Readonly<Record<string, Scenario>> = {
  value: {},
  typedFailure: { act: async (_setup, fail) => fail(refused) },
  throws: { act: async () => { throw thrownByBody; } },
  abortWhileWaiting: {
    act: async (setup, _fail, signal) => {
      setTimeout(() => setup.controller.abort(reason), 0);
      await new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return 'late';
    },
  },
  abortedFirst: { abortedFirst: true },
  beginFails: { faults: () => ({ begin: lost }) },
  abortThenValue: {
    act: async (setup) => {
      setup.controller.abort(reason);
      return 'value';
    },
  },
  abortDuringCommit: { faults: (controller) => ({ onCommit: () => controller.abort(reason) }) },
  commitLost: { faults: () => ({ commit: lost }) },
  commitLostAborted: {
    faults: (controller) => ({ commit: lost, onCommit: () => controller.abort(reason) }),
  },
  commitConflict: { faults: () => ({ commit: conflict }) },
  rollbackFails: {
    faults: () => ({ rollback: lost }),
    act: async (_setup, fail) => fail(refused),
  },
};

function report(setup: Setup, result: Result<string, Refused | DatabaseFailure>) {
  const failure = result.kind === 'failure' ? result.error : undefined;
  const cause: unknown = failure === undefined ? undefined : Reflect.get(failure, 'cause');
  return {
    log: setup.log,
    seen: setup.seen,
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: failure?.name,
    sameFailure: failure === refused,
    sameDefect: result.kind === 'defect' && result.defect === thrownByBody,
    sameCause: cause === lost || cause === conflict,
    transient: failure === undefined ? undefined : isTransient(failure),
  };
}

async function play<Db extends { readonly label: string }>(
  database: (log: string[], faults: Faults, label: string) => Db,
  wrap: (body: Op<string, Refused, Deps<Db>>) => Op<string, Refused | DatabaseFailure, Deps<Db>>,
  scenario: Scenario,
) {
  const setup: Setup = { log: [], controller: new AbortController(), seen: [] };
  const faults = scenario.faults?.(setup.controller) ?? {};
  const body = op<{ deps: Deps<Db>; errors: Refused }>('body')(async (ctx) => {
    setup.log.push('body');
    setup.seen.push(ctx.deps.db.label, ctx.deps.tag);
    if (scenario.act === undefined) return 'value';
    return await scenario.act(setup, (error) => ctx.fail(error), ctx.signal);
  });
  const pool = database(setup.log, faults, 'pool');
  const deps: Deps<Db> = { db: pool, tag: 'kept' };
  if (scenario.abortedFirst === true) setup.controller.abort(reason);
  const result = await run(wrap(body), deps, { signal: setup.controller.signal });
  return { ...report(setup, result), callerDepsKept: deps.db === pool && deps.tag === 'kept' };
}

const results: Record<string, unknown> = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  results['kysely:' + id] = await play(kyselyDb, (body) => kysely(body), scenario);
  results['drizzle:' + id] = await play(drizzleDb, (body) => drizzle(body), scenario);
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;

export interface Played {
  readonly log: readonly string[];
  readonly seen: readonly string[];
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

async function project(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...templates(), ...files });
  await linkWorkspace(dir, ['core']);
  return dir;
}

async function typeCheck(dir: string, ...config: readonly string[]): Promise<Checked> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', ...config],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

async function printed(dir: string, script: string): Promise<Readonly<Record<string, unknown>>> {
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
    transaction: () => ({
      execute: async (work) => {
        log.push('begin');
        await work(database());
        log.push('commit');
        throw lost;
      },
    }),
  });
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

export async function runExample(example: string): Promise<{
  readonly tsc: Checked;
  readonly runs: Readonly<Record<string, unknown>>;
}> {
  const flat = example.replaceAll("'../airlocks/", "'./airlocks/");
  const dir = await project({ 'example.ts': flat, 'harness.mjs': EXAMPLE_HARNESS });
  return { tsc: await typeCheck(dir, 'tsconfig.json'), runs: await printed(dir, 'harness.mjs') };
}
