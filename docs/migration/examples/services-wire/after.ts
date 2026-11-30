import { run } from '@better-effect/core';
import { wire } from '@better-effect/wire';

interface Db {
  query(): number;
}

/** Observable log of the wire services and dispose in reverse order example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const disposed: string[] = [];
  // A factory asks for another by reading it from its deps; the build follows that order.
  const app = wire({
    db: () => {
      log.push('db:ready');
      return {
        query: () => 42,
        async [Symbol.asyncDispose]() {
          disposed.push('db');
        },
      };
    },
    handler: ({ db }: { readonly db: Db }) => ({
      answer: () => db.query(),
      async [Symbol.asyncDispose]() {
        disposed.push('handler');
      },
    }),
  });
  const built = await run(app.deps);
  if (built.kind === 'ok') log.push(`handler:${String(built.value.handler.answer())}`);
  // Disposal runs in the reverse of the build order.
  await app[Symbol.asyncDispose]();
  log.push(`disposed:${disposed.join(',')}`);
  return log;
}
