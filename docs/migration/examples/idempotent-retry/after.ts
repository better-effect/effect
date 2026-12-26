import { idempotent, op, run, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { fakeClock } from '@better-effect/test';

/** Observable log of the mark an op as safe to repeat example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const clock = fakeClock();
  const log: string[] = [];
  let calls = 0;
  const read = op('read')(async (c) => {
    calls += 1;
    if (calls === 1) await c.sleep(1000);
    return 'row';
  });
  // @ts-expect-error -- a timed-out op without the mark cannot be retried
  const unmarked = retry(timeout(read, 50), { times: 1 });
  log.push(`unmarked:${typeof unmarked}`);
  // The mark is a promise by the author: a second call does no harm.
  const pending = run(retry(timeout(idempotent(read), 50), { times: 1 }), {}, { clock });
  // Let the run start its timeout before the virtual time moves.
  await clock.advance(0);
  await clock.advance(50);
  const outcome = await pending;
  log.push(`calls:${String(calls)}`);
  if (outcome.kind === 'ok') log.push(`value:${outcome.value}`);
  return log;
}
