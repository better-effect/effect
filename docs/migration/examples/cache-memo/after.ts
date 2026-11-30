import { op, run } from '@better-effect/core';
import { memo } from '@better-effect/cache';

/** Observable log of the memoise a lookup by key example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  let calls = 0;
  // A factory with arguments names its key; equal keys share one stored result.
  const lookup = memo(
    (_id: number) =>
      op('lookup')(async () => {
        calls += 1;
        return calls;
      }),
    { key: (id) => id },
  );
  const show = async (label: string, id: number): Promise<void> => {
    const outcome = await run(lookup(id));
    if (outcome.kind === 'ok') log.push(`${label}:${String(outcome.value)}`);
  };
  await show('first', 1);
  await show('second', 1);
  log.push(`calls:${String(calls)}`);
  await show('other-key', 2);
  log.push(`calls:${String(calls)}`);
  return log;
}
