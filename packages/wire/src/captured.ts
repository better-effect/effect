export const CAPTURE_TURNS = 1;

export async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await Promise.resolve();
}

export type Captured<A> = PromiseSettledResult<Awaited<A>>;

export async function captured<A>(work: () => A): Promise<[Captured<A>]> {
  const call = async (): Promise<Awaited<A>> => await work();
  return Promise.allSettled([call()]);
}

export function thrownOf(outcome: Captured<unknown>): unknown {
  return outcome.status === 'rejected' ? outcome.reason : undefined;
}
