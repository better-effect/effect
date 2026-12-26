export const EVENT_LOG_TYPES = String.raw`
import { idempotent, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { transaction } from '../airlocks/kysely.ts';
import type { KyselyDatabase } from '../airlocks/kysely.ts';
import { pg } from '../airlocks/pg.ts';
import type { DatabaseFailure } from '../airlocks/sql-failures.ts';
import { sqlite } from '../airlocks/sqlite.ts';
import { eventLog } from './migrated/event-log.ts';
import type { AppendedEvent, EventLogDatabase } from './migrated/event-log.ts';

interface AppDb extends EventLogDatabase, KyselyDatabase<AppDb> {}

const log = eventLog(pg);
export const sqliteLog = eventLog(sqlite);

const addTodo = op<{ deps: { readonly db: AppDb }; errors: DatabaseFailure }>('addTodo')(
  async (ctx) => {
    const [entry] = await ctx.use(
      log.append([{ event: 'todoAdded', primaryKey: 't1', payload: new Uint8Array([1]) }]),
    );
    return entry;
  },
);
export const inTransaction: Op<AppendedEvent | undefined, DatabaseFailure, { readonly db: AppDb }> =
  transaction(idempotent(addTodo));

// @ts-expect-error an event log must have a driver airlock
eventLog();
`;

export const EVENT_LOG_PROBE = String.raw`
import { DatabaseSync } from 'node:sqlite';
import { idempotent, op, run } from '@better-effect/core';
import { transaction } from './airlocks/kysely.ts';
import { DatabaseError } from './airlocks/sql-failures.ts';
import { sqlite } from './airlocks/sqlite.ts';
import { EVENT_LOG_TABLE, eventLog } from './src/migrated/event-log.ts';

const clock = { now: () => 1750000000000, sleep: async () => undefined };
const log = eventLog(sqlite);
const first = () => ({ event: 'todoAdded', primaryKey: 't1', payload: new Uint8Array([1, 2]) });
const second = () => ({ event: 'todoDone', primaryKey: 't2', payload: new Uint8Array([3]) });

const numbersAsText = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === 'number' ? String(value) : value,
    ]),
  );

function createDatabase({ fault, textNumbers = false } = {}) {
  const connection = new DatabaseSync(':memory:');
  connection.exec(EVENT_LOG_TABLE.sqlite);
  const statements = [];

  const command = (name, work) => ({
    execute: async () => {
      statements.push(name);
      if (fault !== undefined) throw fault;
      return work();
    },
  });

  const insert = (table, rows) => {
    const columns = Object.keys(rows[0]);
    const marks = '(' + columns.map(() => '?').join(', ') + ')';
    const sql =
      'insert into ' + table + ' (' + columns.join(', ') + ') values ' +
      rows.map(() => marks).join(', ');
    connection.prepare(sql).run(...rows.flatMap((row) => columns.map((column) => row[column])));
    return [];
  };

  const query = (table, columns, order) => ({
    select: (names) => query(table, [...columns, ...[names].flat()], order),
    selectAll: () => query(table, ['*'], order),
    orderBy: (column, direction = 'asc') =>
      query(table, columns, [...order, column + ' ' + direction]),
    ...command('select', () => {
      const sorted = order.length === 0 ? 'rowid desc' : order.join(', ');
      const sql = 'select ' + columns.join(', ') + ' from ' + table + ' order by ' + sorted;
      const rows = connection.prepare(sql).all();
      return textNumbers ? rows.map(numbersAsText) : rows;
    }),
  });

  const queries = {
    insertInto: (table) => ({
      values: (rows) => command('insert', () => insert(table, [rows].flat())),
    }),
    selectFrom: (table) => query(table, [], []),
  };
  const control = (name) => command(name, () => connection.exec(name));
  const handle = {
    ...queries,
    isTransaction: true,
    commit: () => control('commit'),
    rollback: () => control('rollback'),
  };
  const startTransaction = () => ({
    execute: async () => {
      await control('begin').execute();
      return handle;
    },
  });
  const db = {
    ...queries,
    isTransaction: false,
    connection: () => ({ execute: async (work) => work({ startTransaction }) }),
  };
  return { db, statements };
}

async function valueOf(target, db) {
  const result = await run(target, { db }, { clock });
  if (result.kind === 'ok') return result.value;
  throw new Error('ended ' + result.kind + ': ' + String(result.error ?? result.defect));
}

const shown = (event) => ({ ...event, payload: Array.from(event.payload) });

async function inTransaction(finish) {
  const { db, statements } = createDatabase();
  const body = op('body')(async (ctx) => {
    await ctx.use(log.append([first()]));
    return finish(ctx);
  });
  const result = await run(transaction(idempotent(body)), { db }, { clock });
  const sent = [...statements];
  const entries = await valueOf(log.entries(), db);
  return { kind: result.kind, statements: sent, keys: entries.map((entry) => entry.primaryKey) };
}

async function failing(target) {
  const fault = Object.assign(new Error('database is locked'), {
    code: 'ERR_SQLITE_ERROR',
    errcode: 5,
  });
  const { db, statements } = createDatabase({ fault });
  const result = await run(target, { db }, { clock });
  return {
    kind: result.kind,
    name: result.error?.name,
    sameCause: result.error?.cause === fault,
    statements,
  };
}

const scenarios = {
  batch: async () => {
    const { db, statements } = createDatabase();
    const appended = await valueOf(log.append([first(), second()]), db);
    const sent = [...statements];
    const entries = await valueOf(log.entries(), db);
    return { statements: sent, appended: appended.map(shown), entries: entries.map(shown) };
  },
  nothing: async () => {
    const entries = await valueOf(log.entries(), createDatabase().db);
    const { db, statements } = createDatabase();
    const appended = await valueOf(log.append([]), db);
    return { entries, appended, statements };
  },
  inTransaction: async () => ({
    value: await inTransaction(() => 'done'),
    failure: await inTransaction((ctx) => ctx.fail(new DatabaseError({ cause: 'refused' }))),
  }),
  driverError: async () => ({
    append: await failing(log.append([first()])),
    entries: await failing(log.entries()),
  }),
  aborted: async () => {
    const { db } = createDatabase();
    await valueOf(log.append([first()]), db);
    const signal = AbortSignal.abort(new Error('stop'));
    const result = await run(log.append([second()]), { db }, { clock, signal });
    const entries = await valueOf(log.entries(), db);
    return { kind: result.kind, keys: entries.map((entry) => entry.primaryKey) };
  },
  textNumbers: async () => {
    const { db } = createDatabase({ textNumbers: true });
    await valueOf(log.append([first()]), db);
    const [{ sequence, createdAt }] = await valueOf(log.entries(), db);
    return { sequence, createdAt };
  },
  changedInput: async () => {
    const input = first();
    const [appended] = await valueOf(log.append([input]), createDatabase().db);
    input.event = 'changed';
    input.primaryKey = 'changed';
    return { event: appended.event, primaryKey: appended.primaryKey };
  },
};

const results = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  try {
    results[id] = await scenario();
  } catch (error) {
    results[id] = { crashed: String(error) };
  }
}
process.stdout.write(JSON.stringify(results));
`;
