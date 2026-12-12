import { op, resource, run } from '@better-effect/core';

interface Connection {
  query(sql: string): string;
}

export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const open = op('open')(async (): Promise<Connection> => {
    log.push('acquire');
    return { query: (sql) => sql };
  });
  const connection = resource(open, () => {
    log.push('release');
  });
  const job = async (work: (c: Connection) => void): Promise<void> => {
    await run(
      op('job')(async ({ use }) => {
        work(await use(connection));
      }),
    );
  };
  await job((c) => {
    c.query('select 1');
    log.push('use');
  });
  await job(() => {
    log.push('use-failed');
    throw new Error('boom');
  });
  return log;
}
