import { NamedError, op, panic, resource, run } from '@better-effect/core';

class QueryError extends NamedError('QueryError')<{ readonly message: string }> {}

interface Connection {
  query(sql: string): string;
}

/** Observable log of the release a resource on every exit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const open = op('open')(async (): Promise<Connection> => {
    log.push('acquire');
    return { query: (sql) => sql };
  });
  // The release function runs when the held resource is disposed, on any exit.
  const connection = resource(open, () => {
    log.push('release');
  });
  const job = async (work: (c: Connection) => void): Promise<void> => {
    const opened = await run(connection);
    if (opened.kind !== 'ok') return;
    await using held = opened.value;
    work(held.value);
  };
  await job((c) => {
    c.query('select 1');
    log.push('use');
  });
  try {
    await job(() => {
      log.push('use-failed');
      panic(new QueryError({ message: 'boom' }));
    });
  } catch {
    // the failure is expected; the release already ran
  }
  return log;
}
