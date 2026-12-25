export const OPTION_TYPES = String.raw`
import { op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';

type Isolation =
  | 'read uncommitted'
  | 'read committed'
  | 'repeatable read'
  | 'serializable'
  | 'snapshot';
interface Command {
  execute(): Promise<void>;
}
interface KyselyDb {
  readonly isTransaction: boolean;
  getExecutor(): {
    readonly adapter: {
      readonly supportsMultipleConnections?: boolean;
      readonly supportsOutput?: boolean;
    };
  };
  connection(): {
    execute<T>(
      work: (connection: KyselyConnection) => Promise<T>,
      options?: { readonly signal?: AbortSignal },
    ): Promise<T>;
  };
}
interface KyselyBuilder {
  setIsolationLevel(level: Isolation): KyselyBuilder;
  setAccessMode(mode: 'read only' | 'read write'): KyselyBuilder;
  execute(): Promise<KyselyTx>;
}
interface KyselyConnection {
  startTransaction(): KyselyBuilder;
}
interface KyselyTx extends KyselyDb {
  commit(): Command;
  rollback(): Command;
  savepoint(name: string): Command;
  rollbackToSavepoint(name: string): Command;
  releaseSavepoint(name: string): Command;
}
interface DrizzleDb {
  transaction<T>(work: (handle: DrizzleDb) => Promise<T>): Promise<T>;
}

const k = op<{ deps: { readonly db: KyselyDb } }>('k')(async () => 1);
const d = op<{ deps: { readonly db: DrizzleDb } }>('d')(async () => 1);

export const accepted = [
  kysely(k, { isolation: 'snapshot' }),
  kysely(k, { isolation: 'serializable', readOnly: true }),
  drizzle(d, { isolation: 'read committed', readOnly: false }),
  drizzle(d, { deferrable: true, behavior: 'immediate' }),
];

// @ts-expect-error an unknown isolation level is refused
kysely(k, { isolation: 'bogus' });
// @ts-expect-error readOnly is a boolean
kysely(k, { readOnly: 'yes' });
// @ts-expect-error an unknown isolation level is refused
drizzle(d, { isolation: 'bogus' });
// @ts-expect-error readOnly is a boolean
drizzle(d, { readOnly: 'yes' });
// @ts-expect-error Drizzle lists no snapshot level
drizzle(d, { isolation: 'snapshot' });
`;
