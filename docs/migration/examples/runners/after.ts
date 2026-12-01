import { NamedError, op, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';

class NotFound extends NamedError('not-found')<{ readonly id: number }> {}

// A body is a native async function; a typed failure is raised through the context.
const lookup = (id: number) =>
  op<{ errors: NotFound }>('lookup')(async (c) => {
    if (id <= 0) return c.fail(new NotFound({ id }));
    return id * 7;
  });

// run never rejects: it resolves a Result that is read by its `kind`.
function describe(outcome: Result<number, NotFound>): string {
  if (outcome.kind === 'ok') return `ok:${String(outcome.value)}`;
  if (outcome.kind === 'failure') return `err:${outcome.error.name}`;
  return outcome.kind;
}

/** Observable log of the run an op and read its kind example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  return [describe(await run(lookup(6))), describe(await run(lookup(0)))];
}
