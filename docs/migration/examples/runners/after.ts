import { Tagged, op, run } from '@better-effect/core';
import type { Outcome } from '@better-effect/core';

class NotFound extends Tagged('not-found')<{ readonly id: number }> {}

// A body is a native async function; a typed failure is raised through the context.
const lookup = (id: number) =>
  op<{ errors: NotFound }>()(async (c) => {
    if (id <= 0) return c.fail(new NotFound({ id }));
    return id * 7;
  });

// run never rejects: it resolves an outcome that is read by its `kind`.
function describe(outcome: Outcome<number, NotFound>): string {
  if (outcome.kind === 'ok') return `ok:${String(outcome.value)}`;
  if (outcome.kind === 'failure') return `err:${outcome.error.name}`;
  return outcome.kind;
}

/** Observable log of the run an op and read its kind example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  return [describe(await run(lookup(6))), describe(await run(lookup(0)))];
}
