import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

const BODY = `/** The statement that creates the table of the log; run the one of your database in a migration. */
export const EVENT_LOG_TABLE: Readonly<Record<'postgres' | 'mysql' | 'sqlite', string>> =
  Object.freeze({
    postgres:
      'create table event_log (sequence bigint generated always as identity primary key, ' +
      'id text not null unique, event text not null, primary_key text not null, ' +
      'payload bytea not null, created_at bigint not null)',
    mysql:
      'create table event_log (sequence bigint not null auto_increment primary key, ' +
      'id char(36) not null unique, event text not null, primary_key text not null, ' +
      'payload longblob not null, created_at bigint not null)',
    sqlite:
      'create table event_log (sequence integer primary key autoincrement, ' +
      'id text not null unique, event text not null, primary_key text not null, ' +
      'payload blob not null, created_at integer not null)',
  });

/** An event that is not in the log yet. */
export interface NewEvent {
  readonly event: string;
  readonly primaryKey: string;
  readonly payload: Uint8Array;
}

/** An event that append wrote; createdAt is in milliseconds. */
export interface AppendedEvent extends NewEvent {
  readonly id: string;
  readonly createdAt: number;
}

/** An event read back from the log; sequence gives the order. */
export interface LoggedEvent extends AppendedEvent {
  readonly sequence: number;
}

interface NewRow {
  readonly id: string;
  readonly event: string;
  readonly primary_key: string;
  readonly payload: Uint8Array;
  readonly created_at: number;
}

interface StoredRow {
  readonly sequence: number | bigint | string;
  readonly id: string;
  readonly event: string;
  readonly primary_key: string;
  readonly payload: Uint8Array;
  readonly created_at: number | bigint | string;
}

/** The part of a Kysely database that the log calls; name the table event_log in your database type. */
export interface EventLogDatabase {
  insertInto(table: 'event_log'): {
    values(rows: readonly NewRow[]): { execute(): Promise<unknown> };
  };
  selectFrom(table: 'event_log'): {
    selectAll(): {
      orderBy(column: 'sequence'): { execute(): Promise<readonly StoredRow[]> };
    };
  };
}

/** An append-only log of events in one SQL table. */
export interface EventLog {
  append(
    events: readonly NewEvent[],
  ): Op<readonly AppendedEvent[], DatabaseFailure, { readonly db: EventLogDatabase }>;
  entries(): Op<readonly LoggedEvent[], DatabaseFailure, { readonly db: EventLogDatabase }>;
}

interface LogSpec {
  readonly deps: { readonly db: EventLogDatabase };
  readonly errors: DatabaseFailure;
}

function newRowOf(appended: AppendedEvent): NewRow {
  return {
    id: appended.id,
    event: appended.event,
    primary_key: appended.primaryKey,
    payload: appended.payload,
    created_at: appended.createdAt,
  };
}

function loggedEventOf(row: StoredRow): LoggedEvent {
  return {
    sequence: Number(row.sequence),
    id: row.id,
    event: row.event,
    primaryKey: row.primary_key,
    payload: row.payload,
    createdAt: Number(row.created_at),
  };
}

/** Makes the log; statement is the airlock of your driver: pg, mysql or sqlite. */
export function eventLog(statement: Airlock<DatabaseFailure>): EventLog {
  return {
    append: (events) =>
      op<LogSpec>('eventLog.append')(async ({ deps, now, use }) => {
        const createdAt = now();
        const appended = events.map(
          (input): AppendedEvent => ({
            id: cryptoIds.randomUUID(),
            event: input.event,
            primaryKey: input.primaryKey,
            payload: input.payload,
            createdAt,
          }),
        );
        if (appended.length === 0) return appended;
        const rows = appended.map(newRowOf);
        await use(statement(() => deps.db.insertInto('event_log').values(rows).execute()));
        return appended;
      }),
    entries: () =>
      op<LogSpec>('eventLog.entries')(async ({ deps, use }) => {
        const rows = await use(
          statement(() => deps.db.selectFrom('event_log').selectAll().orderBy('sequence').execute()),
        );
        return rows.map(loggedEventOf);
      }),
  };
}
`;

export const eventLogTemplate: Template = Object.freeze<Template>({
  path: 'src/migrated/event-log.ts',
  text: ({ importStyle, extension }) =>
    [
      ...importLines(importStyle, [
        { from: 'core', values: ['cryptoIds', 'op'], types: ['Airlock', 'Op'] },
      ]),
      `import type { DatabaseFailure } from '../../airlocks/sql-failures${extension}';`,
      '',
      BODY,
    ].join('\n'),
});
