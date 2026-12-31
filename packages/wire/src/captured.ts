import { causeOf, ok, settle } from '@better-effect/core';

export const CAPTURE_TURNS = 2;

export async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await Promise.resolve();
}

export type Captured<A> = PromiseSettledResult<Awaited<A>>;

export async function captured<A>(work: () => A): Promise<[Captured<A>]> {
  const call = async () => ok(await work());
  const asked = await settle(call)({});
  const ended = asked.kind === 'ok' ? asked.value : asked;
  if (ended.kind === 'ok') return [{ status: 'fulfilled', value: ended.value }];
  return [{ status: 'rejected', reason: causeOf(ended) }];
}

export function thrownOf(outcome: Captured<unknown>): unknown {
  return outcome.status === 'rejected' ? outcome.reason : undefined;
}
