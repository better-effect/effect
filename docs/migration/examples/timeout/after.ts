import { op, run, timeout } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';

const quick = op('quick')(async () => 'ok');
const slow = op('slow')(async (c) => {
  await c.sleep(1000);
  return 'late';
});

/** Observable log of the give up after a limit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const clock = fakeClock();
  const log: string[] = [];
  const done = await run(timeout(quick, 50), {}, { clock });
  if (done.kind === 'ok') log.push(`done:${done.value}`);
  // Time is virtual: the run waits on the fake clock, which the test moves.
  const guarded = run(timeout(slow, 50), {}, { clock });
  await clock.advance(50);
  const late = await guarded;
  if (late.kind === 'failure') log.push(`timeout:${String(late.error.ms)}`);
  return log;
}
