import { NamedError, airlock, panic, run } from '@better-effect/core';

class ServiceDown extends NamedError('ServiceDown')<{ readonly message: string }> {}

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
      panic(new ServiceDown({ message: 'down' }));
    }),
  );
  return [`outcome:${outcome.kind}`, `calls:${String(calls)}`];
}
