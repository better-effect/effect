export const chain = (first: () => Promise<number>, second: () => Promise<number>): Promise<number> =>
  first().then(() => second().then((value) => value));
