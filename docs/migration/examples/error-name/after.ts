import { NamedError, op, recover, run } from '@better-effect/core';

class NotFound extends NamedError('NotFound')<{ readonly id: number }> {}

const load = (id: number) =>
  op<{ errors: NotFound }>('load')(async (c) => {
    if (id <= 0) return c.fail(new NotFound({ id }));
    return 'user';
  });

/** Observable log of the tell errors apart by name example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const missing = await run(load(0));
  // The kind says how the run ended; the name says which error it was.
  if (missing.kind === 'failure') log.push(`failure:${missing.error.name}`);
  const recovered = await run(recover(load(0), { NotFound: () => 'guest' }));
  if (recovered.kind === 'ok') log.push(`recovered:${recovered.value}`);
  return log;
}
