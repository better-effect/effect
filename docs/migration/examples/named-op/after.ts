import { op, run } from '@better-effect/core';

const loadUser = op('loadUser')(async () => 'ada');

/** Observable log of the name an op where it is defined example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [`name:${loadUser.name}`];
  const outcome = await run(loadUser);
  if (outcome.kind === 'ok') log.push(`value:${outcome.value}`);
  return log;
}
