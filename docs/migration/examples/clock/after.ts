import { fakeClock } from '@better-effect/test';

/** Observable log of the control time in a test example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  // A fake clock starts at 0 and only moves when the test says so.
  const clock = fakeClock();
  log.push(`t0:${String(clock.now())}`);
  let fired = false;
  const sleeping = clock.sleep(1000).then(() => {
    fired = true;
  });
  await clock.advance(1000);
  await sleeping;
  log.push(`t1:${String(clock.now())}`);
  log.push(`fired:${String(fired)}`);
  return log;
}
