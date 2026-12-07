import { NamedError, op, run } from '@better-effect/core';
import { retry } from '@better-effect/schedule';

class Flaky extends NamedError('flaky')<{ readonly message: string }> {}

/** Observable log of the retry with a limit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  // times: 2 means two more tries after the first, so three attempts at most.
  let calls = 0;
  const flaky = op<{ errors: Flaky }>('flaky')(async (c) => {
    calls += 1;
    if (calls < 3) return c.fail(new Flaky({ message: 'boom' }));
    return 'ok';
  });
  const recovered = await run(retry(flaky, { times: 2 }));
  log.push(`attempts:${String(calls)}`);
  if (recovered.kind === 'ok') log.push(`value:${recovered.value}`);
  calls = 0;
  const hopeless = op<{ errors: Flaky }>('hopeless')(async (c) => {
    calls += 1;
    return c.fail(new Flaky({ message: 'boom' }));
  });
  const gaveUp = await run(retry(hopeless, { times: 2 }));
  log.push(`attempts:${String(calls)}`);
  if (gaveUp.kind === 'failure') log.push(`gave-up:${gaveUp.error.message}`);
  return log;
}
