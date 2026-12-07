export const store = Layer.succeed(Store, { load: (id: string) => fetchItem(id) });
export const table = Layer.sync(Table, () => ({ query: (input: string) => lookup(input) }));
