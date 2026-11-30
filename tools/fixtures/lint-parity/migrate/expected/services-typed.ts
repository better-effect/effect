export const store = { store: (): Store => ({ load: (id: string) => fetchItem(id) }) };
export const table = { table: (): Table => ({ query: (input: string) => lookup(input) }) };
