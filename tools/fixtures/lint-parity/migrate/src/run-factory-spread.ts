declare const main: unknown;
declare const impl: unknown;

const plain = { store: () => impl, ...{ log: () => impl } };
// oxfmt-ignore
export const exit = await run(main, plain);
