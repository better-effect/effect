import { NamedError, airlock, run } from '@better-effect/core';

class Unavailable extends NamedError('Unavailable') {
  readonly transient = true;
}

/** Observable log of the call once, as Effect does, example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  let calls = 0;
  // Without the option, a failure marked transient is tried again.
  const once = airlock({ classify: () => new Unavailable(), retryOnError: false });
  const outcome = await run(
    once(async () => {
      calls += 1;
      throw new Error('down');
    }),
  );
  return [`outcome:${outcome.kind}`, `calls:${String(calls)}`];
}
