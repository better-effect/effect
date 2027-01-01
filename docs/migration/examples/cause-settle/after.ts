import { NamedError, op, panic, run, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';

class BrokenOperation extends NamedError('BrokenOperation')<{ readonly message: string }> {}

class Bad extends NamedError('bad') {}

const failing = op<{ errors: Bad }>('failing')(async (c) => c.fail(new Bad()));
const fine = op('fine')(async () => 1);
const broken = op('broken')(async (): Promise<number> => {
  panic(new BrokenOperation({ message: 'defect' }));
});

// settle turns every ending of an op into a value; the settled op itself cannot fail.
async function settled<A, E>(target: Op<A, E, object>): Promise<Result<A, E> | undefined> {
  const outer = await run(settle(target));
  return outer.kind === 'ok' ? outer.value : undefined;
}

function show(outcome: Result<number, Bad> | undefined): string {
  if (outcome?.kind === 'ok') return `ok:${String(outcome.value)}`;
  if (outcome?.kind === 'failure') return `err:${outcome.error.name}`;
  return outcome?.kind ?? 'none';
}

/** Observable log of the turn a failure into a value example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  log.push(`settled:${show(await settled(failing))}`);
  log.push(`settled:${show(await settled(fine))}`);
  let threw = false;
  let kind: string | undefined;
  try {
    kind = (await settled(broken))?.kind;
  } catch {
    threw = true;
  }
  log.push(`never-throws:${String(!threw && kind === 'defect')}`);
  return log;
}
