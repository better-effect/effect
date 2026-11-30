declare const load: (id: string) => Promise<string>;

export const read = op()(async ({ use }) => {
  const cache = await use(Cache.make({ lookup: load, capacity: 4 }));
  return await use(cache('a'));
});
