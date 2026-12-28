export async function settledOf<R>(work: () => Promise<R>): Promise<PromiseSettledResult<R>> {
  const [settled] = await Promise.allSettled([work()]);
  return settled;
}
