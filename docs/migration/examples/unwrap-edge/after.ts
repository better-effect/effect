import { NamedError, op, run, unwrap } from '@better-effect/core';

class Declined extends NamedError('Declined') {}

const charge = (amount: number) =>
  op<{ errors: Declined }>('charge')(async (c) => {
    if (amount <= 0) return c.fail(new Declined());
    return amount;
  });

// An edge: the framework that calls this handler expects a rejected promise on failure.
const handler = async (amount: number): Promise<number> => unwrap(await run(charge(amount)));

/** Observable log of the reject at the edge example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  log.push(`value:${String(await handler(5))}`);
  try {
    await handler(0);
  } catch (error) {
    log.push(`rejected:${String(error instanceof Declined)}`);
  }
  return log;
}
